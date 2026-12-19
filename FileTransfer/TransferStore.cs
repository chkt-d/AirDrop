using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

internal sealed record Device(Guid Id, string Name, string TokenHash);
internal sealed record DeviceOption(Guid Id, string Name);
internal sealed record TextSummary(string Preview, bool Truncated)
{
    // Keep recurring inbox responses small. The original is available via the protected download.
    public static TextSummary From(string text)
    {
        const int limit = 320;
        if (text.Length <= limit) return new(text, false);
        var end = char.IsHighSurrogate(text[limit - 1]) ? limit - 1 : limit;
        return new(text[..end], true);
    }
}

internal sealed record Transfer(
    Guid Id, Guid RecipientId, string SenderName, string Name, long Size, DateTimeOffset SentAt,
    TextSummary? Message = null, Guid? BatchId = null, Guid? SenderId = null,
    DateTimeOffset? AutoBatchStartedAt = null, Guid? ShortcutRunId = null);

internal sealed partial class TransferStore
{
    private const long StorageLimit = 10L * 1024 * 1024 * 1024;
    private readonly object _gate = new();
    private readonly string _devicesPath;
    private readonly string _transfersPath;
    private readonly List<Device> _devices;
    private readonly Dictionary<Guid, Transfer> _transfers;
    private long _reservedBytes;

    public TransferStore(string root)
    {
        if (OperatingSystem.IsWindows())
            Directory.CreateDirectory(root);
        else
            Directory.CreateDirectory(root, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);

        PairingKeyPath = Path.Combine(root, "pairing-key.txt");
        if (!File.Exists(PairingKeyPath))
            File.WriteAllText(PairingKeyPath, Convert.ToHexString(RandomNumberGenerator.GetBytes(16)) + Environment.NewLine);

        PairingKey = File.ReadAllText(PairingKeyPath).Trim();
        _shortcutsPath = Path.Combine(root, "shortcuts");
        _devicesPath = Path.Combine(root, "devices.json");
        _devices = File.Exists(_devicesPath)
            ? JsonSerializer.Deserialize<List<Device>>(File.ReadAllText(_devicesPath)) ?? []
            : [];

        _transfersPath = Path.Combine(root, "transfers");
        Directory.CreateDirectory(_transfersPath);
        foreach (var staging in Directory.EnumerateDirectories(_transfersPath, ".pending-*"))
            Directory.Delete(staging, recursive: true);

        _transfers = Directory.EnumerateDirectories(_transfersPath)
            .Where(directory => File.Exists(Path.Combine(directory, "metadata.json")))
            .Select(directory => JsonSerializer.Deserialize<Transfer>(
                File.ReadAllText(Path.Combine(directory, "metadata.json")))!)
            .ToDictionary(transfer => transfer.Id);
        InitializeUploads(root);
    }

    public string PairingKeyPath { get; }
    public string PairingKey { get; }

    public string PairDevice(string name)
    {
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        lock (_gate)
        {
            var existing = _devices.FindIndex(device => device.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
            var device = new Device(existing >= 0 ? _devices[existing].Id : Guid.NewGuid(), name, Hash(token));
            var updated = new List<Device>(_devices);
            if (existing >= 0)
                updated[existing] = device;
            else
                updated.Add(device);

            var temporaryPath = _devicesPath + ".tmp";
            File.WriteAllText(temporaryPath, JsonSerializer.Serialize(updated));
            File.Move(temporaryPath, _devicesPath, overwrite: true);
            _devices.Clear();
            _devices.AddRange(updated);
        }
        return token;
    }

    public Device? Authenticate(string? token)
    {
        if (token?.Length != 64)
            return null;

        var hash = Hash(token);
        lock (_gate)
            return _devices.Find(device => device.TokenHash == hash);
    }

    public Device? FindDevice(Guid id)
    {
        lock (_gate)
            return _devices.Find(device => device.Id == id);
    }

    public DeviceOption[] GetDevices(Guid currentId)
    {
        lock (_gate)
            return _devices.Where(device => device.Id != currentId)
                .Select(device => new DeviceOption(device.Id, device.Name)).ToArray();
    }

    public Transfer[] GetInbox(Guid deviceId)
    {
        lock (_gate)
        {
            var inbox = _transfers.Values.Where(transfer => transfer.RecipientId == deviceId).ToArray();
            var autoBatchCounts = inbox.Where(transfer => transfer.AutoBatchStartedAt.HasValue)
                .CountBy(transfer => transfer.BatchId!.Value).ToDictionary();
            return inbox.OrderByDescending(transfer => transfer.SentAt)
                .Select(transfer => transfer.AutoBatchStartedAt.HasValue && autoBatchCounts[transfer.BatchId!.Value] == 1
                    ? transfer with { BatchId = null }
                    : transfer)
                .ToArray();
        }
    }

    public Transfer[] GetBatch(Guid id, Guid deviceId)
    {
        lock (_gate)
            return _transfers.Values.Where(transfer => transfer.RecipientId == deviceId && transfer.BatchId == id)
                .OrderBy(transfer => transfer.SentAt).ThenBy(transfer => transfer.Id).ToArray();
    }

    public async Task<Transfer?> SaveAsync(Device sender, Guid recipientId, string name, long length,
        Stream source, CancellationToken cancellationToken, TextSummary? message = null, Guid? shortcutRunId = null)
    {
        lock (_gate)
        {
            if (_transfers.Values.Sum(transfer => transfer.Size) + _reservedBytes + length > StorageLimit)
                return null;
            _reservedBytes += length;
        }

        var transfer = new Transfer(Guid.NewGuid(), recipientId, sender.Name, name, length, default, message,
            SenderId: sender.Id, ShortcutRunId: shortcutRunId);
        var staging = Path.Combine(_transfersPath, ".pending-" + transfer.Id.ToString("N"));
        try
        {
            Directory.CreateDirectory(staging);
            await using (var output = File.Create(Path.Combine(staging, "content")))
                await source.CopyToAsync(output, cancellationToken);

            lock (_gate)
            {
                cancellationToken.ThrowIfCancellationRequested();
                return CommitTransfer(staging, transfer);
            }
        }
        finally
        {
            lock (_gate)
                _reservedBytes -= length;
            if (Directory.Exists(staging))
                Directory.Delete(staging, recursive: true);
        }
    }

    // Called with _gate held so concurrent completions see the same batch assignment.
    private Transfer CommitTransfer(string directory, Transfer transfer)
    {
        transfer = transfer with { SentAt = DateTimeOffset.UtcNow };
        if (transfer.BatchId is null && transfer.Message is null)
        {
            var fromSameSender = _transfers.Values.Where(item =>
                item.SenderId == transfer.SenderId && item.RecipientId == transfer.RecipientId);
            if (transfer.ShortcutRunId is Guid runId)
            {
                var existing = fromSameSender.FirstOrDefault(item => item.ShortcutRunId == runId);
                transfer = transfer with { BatchId = existing?.BatchId ?? transfer.Id };
            }
            else
            {
                var cutoff = transfer.SentAt.AddMinutes(-1);
                var existing = fromSameSender.FirstOrDefault(item =>
                    item.AutoBatchStartedAt >= cutoff && item.AutoBatchStartedAt <= transfer.SentAt);
                transfer = transfer with
                {
                    BatchId = existing?.BatchId ?? transfer.Id,
                    AutoBatchStartedAt = existing?.AutoBatchStartedAt ?? transfer.SentAt
                };
            }
        }

        File.WriteAllText(Path.Combine(directory, "metadata.json"), JsonSerializer.Serialize(transfer));
        Directory.Move(directory, TransferDirectory(transfer.Id));
        _transfers.Add(transfer.Id, transfer);
        return transfer;
    }

    public (Stream Stream, string Name)? OpenDownload(Guid id, Guid deviceId, bool fileOnly = false)
    {
        lock (_gate)
        {
            if (!_transfers.TryGetValue(id, out var transfer) || transfer.RecipientId != deviceId ||
                (fileOnly && transfer.Message is not null))
                return null;

            var content = Path.Combine(TransferDirectory(id), "content");
            if (!File.Exists(content))
                return null;

            var stream = new FileStream(content, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
            return (stream, transfer.Name);
        }
    }

    public bool Delete(Guid id, Guid deviceId)
    {
        lock (_gate)
        {
            if (!_transfers.TryGetValue(id, out var transfer) || transfer.RecipientId != deviceId)
                return false;

            var directory = TransferDirectory(id);
            var staging = Path.Combine(_transfersPath, ".pending-delete-" + id.ToString("N"));
            Directory.Move(directory, staging);
            _transfers.Remove(id);
            Directory.Delete(staging, recursive: true);
            return true;
        }
    }

    private string TransferDirectory(Guid id) => Path.Combine(_transfersPath, id.ToString("N"));
    private static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
}
