using System.Security.Cryptography;
using System.Text.Json;

internal sealed record UploadInfo(Guid Id, Guid SenderId, Guid RecipientId, string SenderName, string Name, long Size, Guid? BatchId = null);
internal sealed record UploadStatus(long Offset, string[] Hashes, bool Complete);
internal sealed class UploadError(string message, int status) : Exception(message)
{
    public int Status { get; } = status;
}

internal sealed partial class TransferStore
{
    public const int ChunkSize = 4 * 1024 * 1024;
    private const long MaxUploadSize = 1024L * 1024 * 1024;
    private readonly SemaphoreSlim _uploadLock = new(1, 1);
    private string _uploadsPath = null!;

    private void InitializeUploads(string root)
    {
        _uploadsPath = Path.Combine(root, "uploads");
        Directory.CreateDirectory(_uploadsPath);
        foreach (var directory in Directory.EnumerateDirectories(_uploadsPath))
        {
            var manifest = Path.Combine(directory, "upload.json");
            if (!File.Exists(manifest)) continue;
            var upload = JsonSerializer.Deserialize<UploadInfo>(File.ReadAllText(manifest));
            if (upload is not null) _reservedBytes += upload.Size;
        }
        RemoveExpiredUploads();
    }

    private void RemoveExpiredUploads()
    {
        foreach (var directory in Directory.EnumerateDirectories(_uploadsPath))
        {
            var manifest = Path.Combine(directory, "upload.json");
            var content = Path.Combine(directory, "content");
            var lastActivity = File.Exists(content) ? File.GetLastWriteTimeUtc(content) : Directory.GetLastWriteTimeUtc(directory);
            if (lastActivity > DateTime.UtcNow.AddDays(-7)) continue;
            var upload = File.Exists(manifest) ? JsonSerializer.Deserialize<UploadInfo>(File.ReadAllText(manifest)) : null;
            Directory.Delete(directory, true);
            if (upload is not null) lock (_gate) _reservedBytes -= upload.Size;
        }
    }

    private string UploadDirectory(Guid id) => Path.Combine(_uploadsPath, id.ToString("N"));

    private UploadInfo? ReadUpload(Guid id, Guid senderId, out bool complete)
    {
        var directory = UploadDirectory(id);
        complete = false;
        if (!Directory.Exists(directory))
        {
            directory = TransferDirectory(id);
            complete = true;
        }
        var path = Path.Combine(directory, "upload.json");
        if (!File.Exists(path)) return null;
        var upload = JsonSerializer.Deserialize<UploadInfo>(File.ReadAllText(path));
        return upload?.SenderId == senderId ? upload : null;
    }

    public async Task<UploadStatus> StartUploadAsync(Guid id, Device sender, Guid recipientId, string name, long size, Guid? batchId)
    {
        if (id == Guid.Empty || size is <= 0 or > MaxUploadSize || recipientId == sender.Id || FindDevice(recipientId) is null)
            throw new UploadError("Проверь получателя и размер файла. Максимум — 1 ГиБ.", 400);
        name = Path.GetFileName(name.Replace('\\', '/'));
        name = new string(name.Where(character => !char.IsControl(character)).Take(180).ToArray()).Trim();
        if (name is "" or "." or "..") name = "file";
        await _uploadLock.WaitAsync();
        try
        {
            RemoveExpiredUploads();
            var existing = ReadUpload(id, sender.Id, out var complete);
            if (existing is not null)
            {
                if (existing.RecipientId != recipientId || existing.Name != name || existing.Size != size)
                    throw new UploadError("Данные файла изменились. Выбери файл заново.", 409);
                if (!complete && batchId is not null && batchId != Guid.Empty && batchId != existing.BatchId)
                {
                    existing = existing with { BatchId = batchId };
                    var manifest = Path.Combine(UploadDirectory(id), "upload.json");
                    var temporaryManifest = manifest + ".tmp";
                    File.WriteAllText(temporaryManifest, JsonSerializer.Serialize(existing));
                    File.Move(temporaryManifest, manifest, overwrite: true);
                }
                return await GetUploadStatusAsync(existing, complete);
            }
            var directory = UploadDirectory(id);
            if (Directory.Exists(directory) || Directory.Exists(TransferDirectory(id)))
                throw new UploadError("Загрузка недоступна.", 409);
            lock (_gate)
            {
                if (_transfers.Values.Sum(transfer => transfer.Size) + _reservedBytes + size > StorageLimit)
                    throw new UploadError("Хранилище заполнено. Освободи место во входящих и попробуй ещё раз.", 507);
                _reservedBytes += size;
            }
            try
            {
                Directory.CreateDirectory(directory);
                var upload = new UploadInfo(id, sender.Id, recipientId, sender.Name, name, size, batchId == Guid.Empty ? null : batchId);
                File.WriteAllText(Path.Combine(directory, "upload.json"), JsonSerializer.Serialize(upload));
                using (File.Create(Path.Combine(directory, "content"))) { }
                return new UploadStatus(0, [], false);
            }
            catch
            {
                lock (_gate) _reservedBytes -= size;
                if (Directory.Exists(directory)) Directory.Delete(directory, true);
                throw;
            }
        }
        finally { _uploadLock.Release(); }
    }

    private async Task<UploadStatus> GetUploadStatusAsync(UploadInfo upload, bool complete)
    {
        var path = Path.Combine(complete ? TransferDirectory(upload.Id) : UploadDirectory(upload.Id), "content");
        await using var file = new FileStream(path, complete ? FileMode.Open : FileMode.OpenOrCreate,
            complete ? FileAccess.Read : FileAccess.ReadWrite, complete ? FileShare.Read : FileShare.None, ChunkSize, true);
        var length = file.Length;
        if (complete && length != upload.Size) throw new UploadError("Данные загрузки повреждены.", 409);
        if (length > upload.Size)
        {
            length = upload.Size - upload.Size % ChunkSize;
            file.SetLength(length);
        }
        // A stopped process can leave an incomplete chunk at the end of the file.
        if (length != upload.Size && length % ChunkSize != 0)
        {
            length -= length % ChunkSize;
            file.SetLength(length);
        }
        var hashes = new List<string>();
        var buffer = new byte[ChunkSize];
        while (file.Position < length)
        {
            var count = (int)Math.Min(ChunkSize, length - file.Position);
            await file.ReadExactlyAsync(buffer.AsMemory(0, count));
            hashes.Add(Convert.ToHexString(SHA256.HashData(buffer.AsSpan(0, count))));
        }
        return new UploadStatus(length, hashes.ToArray(), complete);
    }

    public async Task<UploadStatus> WriteChunkAsync(Guid id, Guid senderId, long offset, IFormFile chunk, CancellationToken cancellationToken)
    {
        await _uploadLock.WaitAsync(cancellationToken);
        try
        {
            var upload = ReadUpload(id, senderId, out var complete) ?? throw new UploadError("Загрузка не найдена.", 404);
            if (complete) return new UploadStatus(upload.Size, [], true);
            var path = Path.Combine(UploadDirectory(id), "content");
            await using var file = new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None, 81920, true);
            var expected = Math.Min(ChunkSize, upload.Size - offset);
            if (offset != file.Length || offset < 0 || expected <= 0 || chunk.Length != expected)
                throw new UploadError("Положение части изменилось. Повтори отправку.", 409);
            file.Position = offset;
            try
            {
                await using var source = chunk.OpenReadStream();
                await source.CopyToAsync(file, cancellationToken);
                await file.FlushAsync(cancellationToken);
            }
            catch
            {
                file.SetLength(offset);
                throw;
            }
            return new UploadStatus(file.Length, [], false);
        }
        finally { _uploadLock.Release(); }
    }

    public async Task CompleteUploadAsync(Guid id, Guid senderId)
    {
        await _uploadLock.WaitAsync();
        try
        {
            var upload = ReadUpload(id, senderId, out var complete) ?? throw new UploadError("Загрузка не найдена.", 404);
            if (complete) return;
            var directory = UploadDirectory(id);
            if (new FileInfo(Path.Combine(directory, "content")).Length != upload.Size)
                throw new UploadError("Файл загружен не полностью.", 409);
            var transfer = new Transfer(upload.Id, upload.RecipientId, upload.SenderName, upload.Name, upload.Size, DateTimeOffset.UtcNow, BatchId: upload.BatchId);
            File.WriteAllText(Path.Combine(directory, "metadata.json"), JsonSerializer.Serialize(transfer));
            lock (_gate)
            {
                Directory.Move(directory, TransferDirectory(id));
                _transfers.Add(id, transfer);
                _reservedBytes -= upload.Size;
            }
        }
        finally { _uploadLock.Release(); }
    }
}
