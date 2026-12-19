using System.Security.Cryptography;
using System.Text.Json;

internal sealed record ShortcutAccess(Guid RecipientId, string DeviceTokenHash, string KeyHash);

internal sealed partial class TransferStore
{
    private readonly string _shortcutsPath;

    public Guid? GetShortcutRecipient(Device sender)
    {
        lock (_gate)
            return ReadShortcut(sender)?.RecipientId;
    }

    public string? CreateShortcut(Device sender, Guid recipientId)
    {
        lock (_gate)
        {
            if (recipientId == sender.Id || FindDevice(recipientId) is null ||
                FindDevice(sender.Id)?.TokenHash != sender.TokenHash)
                return null;

            var key = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            Directory.CreateDirectory(_shortcutsPath);
            var path = ShortcutPath(sender.Id);
            var temporary = path + ".tmp";
            var access = new ShortcutAccess(recipientId, sender.TokenHash, Hash(key));
            File.WriteAllText(temporary, JsonSerializer.Serialize(access));
            File.Move(temporary, path, overwrite: true);
            return $"{sender.Id:N}.{key}";
        }
    }

    public void RevokeShortcut(Device sender)
    {
        lock (_gate)
        {
            if (ReadShortcut(sender) is not null)
                File.Delete(ShortcutPath(sender.Id));
        }
    }

    public (Device Sender, Guid RecipientId)? AuthenticateShortcut(string credential)
    {
        if (credential.Length != 97 || credential[32] != '.' ||
            !Guid.TryParseExact(credential.AsSpan(0, 32), "N", out var senderId))
            return null;

        lock (_gate)
        {
            var sender = FindDevice(senderId);
            var access = sender is null ? null : ReadShortcut(sender);
            return sender is not null && access is not null && access.KeyHash == Hash(credential[33..])
                ? (sender, access.RecipientId)
                : null;
        }
    }

    private ShortcutAccess? ReadShortcut(Device sender)
    {
        var path = ShortcutPath(sender.Id);
        if (!File.Exists(path)) return null;
        var access = JsonSerializer.Deserialize<ShortcutAccess>(File.ReadAllText(path));
        return access?.DeviceTokenHash == sender.TokenHash ? access : null;
    }

    private string ShortcutPath(Guid senderId) => Path.Combine(_shortcutsPath, senderId.ToString("N") + ".json");
}
