using System.Security.Cryptography;
using System.IO.Compression;
using System.Text;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.FileProviders;

const long maxFileSize = 1024L * 1024 * 1024;
const int maxTextLength = 10000;
const long maxRequestSize = maxFileSize + 1024 * 1024;
const string deviceCookie = "bunker_device";

var builder = WebApplication.CreateBuilder(args);
var storageRoot = Path.GetFullPath(
    builder.Configuration["StoragePath"] ?? "data", builder.Environment.ContentRootPath);
var store = new TransferStore(storageRoot);
builder.Services.AddDataProtection()
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(storageRoot, "antiforgery-keys")));
builder.Services.AddAntiforgery(options =>
    options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest);
builder.Services.Configure<ForwardedHeadersOptions>(options =>
    options.ForwardedHeaders = ForwardedHeaders.XForwardedProto);
builder.Services.Configure<FormOptions>(options =>
    options.MultipartBodyLengthLimit = maxRequestSize);
builder.WebHost.ConfigureKestrel(options =>
    options.Limits.MaxRequestBodySize = maxRequestSize);

var app = builder.Build();
app.Logger.LogInformation("Ключ подключения устройств находится в {PairingKeyPath}", store.PairingKeyPath);

app.UseForwardedHeaders();
var localClientBuild = Path.Combine(app.Environment.ContentRootPath, "ClientApp", "dist");
if (app.Environment.IsDevelopment() && Directory.Exists(localClientBuild))
{
    var clientFiles = new PhysicalFileProvider(localClientBuild);
    app.Lifetime.ApplicationStopped.Register(clientFiles.Dispose);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = clientFiles });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = clientFiles });
}
else
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}
app.UseRouting();
app.Use(async (context, next) =>
{
    if (context.GetEndpoint()?.Metadata.GetMetadata<PairedDeviceRequired>() is not null)
    {
        var device = CurrentDevice(context);
        if (device is null)
        {
            context.Response.Headers.CacheControl = "no-store";
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }
        context.Features.Set(device);
    }
    await next(context);
});
app.UseAntiforgery();

var api = app.MapGroup("/api");
api.AddEndpointFilter(async (invocation, next) =>
{
    invocation.HttpContext.Response.Headers.CacheControl = "no-store";
    return await next(invocation);
});

api.MapGet("/session", (HttpContext context, IAntiforgery antiforgery) =>
{
    var token = antiforgery.GetAndStoreTokens(context);
    var device = CurrentDevice(context);
    return Results.Ok(new
    {
        device = device is null ? null : new { device.Id, device.Name },
        token = new { name = token.FormFieldName, value = token.RequestToken }
    });
});

api.MapPost("/devices", (
    [FromForm] string name, [FromForm] string key, HttpContext context) =>
{
    name = name.Trim();
    if (name.Length is < 1 or > 40 || name.Any(char.IsControl))
        return Error("Имя устройства должно содержать от 1 до 40 символов.", 400);

    if (!CryptographicOperations.FixedTimeEquals(
        Encoding.UTF8.GetBytes(key.Trim()), Encoding.UTF8.GetBytes(store.PairingKey)))
        return Error("Ключ подключения не подошёл.", 403);

    var credential = store.PairDevice(name);
    context.Response.Cookies.Append(deviceCookie, credential, new CookieOptions
    {
        HttpOnly = true,
        Secure = context.Request.IsHttps,
        SameSite = SameSiteMode.Strict,
        MaxAge = TimeSpan.FromDays(365),
        Path = "/",
        IsEssential = true
    });
    return Results.NoContent();
});

var paired = api.MapGroup("").WithMetadata(new PairedDeviceRequired());

paired.MapGet("/devices", (HttpContext context) =>
{
    var device = CurrentDevice(context);
    return device is null
        ? Results.Unauthorized()
        : Results.Ok(store.GetDevices(device.Id));
});

paired.MapGet("/inbox", (HttpContext context) =>
{
    var device = CurrentDevice(context);
    return device is null
        ? Results.Unauthorized()
        : Results.Ok(store.GetInbox(device.Id).Select(file => new
        {
            file.Id, file.RecipientId, file.SenderName, file.Name, file.Size, file.SentAt, file.Message, file.BatchId
        }));
});

paired.MapGet("/shortcuts/access", (HttpContext context) =>
    Results.Ok(new { RecipientId = store.GetShortcutRecipient(CurrentDevice(context)!) }));

paired.MapPost("/shortcuts/access", ([FromForm] Guid recipientId, HttpContext context) =>
{
    var key = store.CreateShortcut(CurrentDevice(context)!, recipientId);
    return key is null
        ? Error("Выбери другое подключённое устройство.", 400)
        : Results.Ok(new { Key = key });
});

paired.MapPost("/shortcuts/revoke", ([FromForm] string confirm, HttpContext context) =>
{
    if (confirm != "revoke") return Error("Подтверди отключение команды.", 400);
    store.RevokeShortcut(CurrentDevice(context)!);
    return Results.NoContent();
});

api.MapPost("/shortcuts/batch", (HttpContext context) =>
    store.AuthenticateShortcut(context.Request.Headers["X-Peredai-Shortcut"].ToString()) is null
        ? Error("Ключ команды недействителен. Выпусти новый в «Передай».", 401)
        : Results.Text(Guid.NewGuid().ToString("D")));

api.MapPost("/shortcuts/send", async (HttpContext context) =>
{
    var access = store.AuthenticateShortcut(context.Request.Headers["X-Peredai-Shortcut"].ToString());
    if (access is null) return Error("Ключ команды недействителен. Выпусти новый в «Передай».", 401);
    if (!context.Request.HasFormContentType) return Error("Выбери тело запроса «Форма».", 415);

    IFormCollection form;
    try { form = await context.Request.ReadFormAsync(context.RequestAborted); }
    catch (InvalidDataException) { return Error("Проверь формат и размер файла в команде.", 400); }
    var file = form.Files.GetFile("file");
    if (file is null || form.Files.Count != 1 || file.Length is <= 0 or > maxFileSize)
        return Error("Добавь один непустой файл до 1 ГиБ в поле file.", 400);
    Guid? shortcutRunId = null;
    if (form.TryGetValue("batchId", out var value))
    {
        if (value.Count != 1 || !Guid.TryParseExact(value.ToString().Trim(), "D", out var id) || id == Guid.Empty)
            return Error("В поле batchId подставь ответ запроса, который создаёт пачку перед повтором.", 400);
        shortcutRunId = id;
    }

    var (sender, recipientId) = access.Value;
    var transfer = await SaveFile(sender, recipientId, file, context.RequestAborted, shortcutRunId);
    return TransferResult(transfer);
});

paired.MapPost("/transfers", async (
    [FromForm] Guid recipientId, IFormFile? file, [FromForm] string? text, HttpContext context) =>
{
    var sender = CurrentDevice(context);
    if (sender is null)
        return Results.Unauthorized();

    if (recipientId == sender.Id || store.FindDevice(recipientId) is null)
        return Error("Выбери другое подключённое устройство.", 400);

    Transfer? transfer;
    if (file is not null)
    {
        if (text is not null)
            return Error("Отправь файл и текст отдельно.", 400);
        if (file.Length is <= 0 or > maxFileSize)
            return Error("Выбери непустой файл размером до 1 ГиБ.", 400);

        transfer = await SaveFile(sender, recipientId, file, context.RequestAborted);
    }
    else
    {
        // Browsers submit textarea line breaks as CRLF in multipart forms.
        text = text?.Replace("\r\n", "\n");
        if (string.IsNullOrWhiteSpace(text) || text.Length > maxTextLength)
            return Error("Введи текст или ссылку длиной до 10 000 символов.", 400);

        using var source = new MemoryStream(Encoding.UTF8.GetBytes(text));
        transfer = await store.SaveAsync(sender, recipientId, "message.txt", source.Length, source,
            context.RequestAborted, TextSummary.From(text));
    }
    return TransferResult(transfer);
});

paired.MapPost("/uploads/{id:guid}", async (Guid id, [FromForm] Guid recipientId, [FromForm] string name,
    [FromForm] long size, [FromForm] Guid? batchId, HttpContext context) =>
{
    try { return Results.Ok(await store.StartUploadAsync(id, CurrentDevice(context)!, recipientId, name, size, batchId)); }
    catch (UploadError error) { return Error(error.Message, error.Status); }
});

paired.MapPost("/uploads/{id:guid}/chunk", async (Guid id, [FromForm] long offset, [FromForm] IFormFile chunk,
    HttpContext context) =>
{
    try { return Results.Ok(await store.WriteChunkAsync(id, CurrentDevice(context)!.Id, offset, chunk, context.RequestAborted)); }
    catch (UploadError error) { return Error(error.Message, error.Status); }
});

paired.MapPost("/uploads/{id:guid}/complete", async (Guid id, [FromForm] string confirm, HttpContext context) =>
{
    if (confirm != "complete") return Error("Подтверди завершение загрузки.", 400);
    try
    {
        await store.CompleteUploadAsync(id, CurrentDevice(context)!.Id);
        return Results.Ok(new { id });
    }
    catch (UploadError error) { return Error(error.Message, error.Status); }
});

paired.MapGet("/batches/{id:guid}/zip", async (Guid id, HttpContext context) =>
{
    var device = CurrentDevice(context)!;
    var files = store.GetBatch(id, device.Id);
    if (files.Length == 0) return Results.NotFound();

    var temporaryPath = Path.GetTempFileName();
    FileStream? output = null;
    var transferred = false;
    try
    {
        output = new FileStream(temporaryPath, FileMode.Create, FileAccess.ReadWrite, FileShare.Read,
            81920, FileOptions.Asynchronous | FileOptions.DeleteOnClose);
        using (var archive = new ZipArchive(output, ZipArchiveMode.Create, leaveOpen: true))
        {
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var file in files)
            {
                var name = file.Name;
                var stem = Path.GetFileNameWithoutExtension(name);
                var extension = Path.GetExtension(name);
                for (var suffix = 2; !names.Add(name); suffix++) name = $"{stem} ({suffix}){extension}";
                var download = store.OpenDownload(file.Id, device.Id);
                if (download is null) return Results.NotFound();
                await using var source = download.Value.Stream;
                var entry = archive.CreateEntry(name, CompressionLevel.NoCompression);
                await using var destination = entry.Open();
                await source.CopyToAsync(destination, context.RequestAborted);
            }
        }
        output.Position = 0;
        var result = Results.File(output, "application/zip", "peredai.zip");
        transferred = true;
        output = null;
        return result;
    }
    finally
    {
        if (output is not null) await output.DisposeAsync();
        else if (!transferred && File.Exists(temporaryPath)) File.Delete(temporaryPath);
    }
});

paired.MapGet("/transfers/{id:guid}/preview", (Guid id, HttpContext context) =>
{
    var file = store.OpenDownload(id, CurrentDevice(context)!.Id, fileOnly: true);
    if (file is null) return Results.NotFound();

    var (stream, name) = file.Value;
    var type = ImageContentType(name) ??
        (Path.GetExtension(name).Equals(".pdf", StringComparison.OrdinalIgnoreCase) ? "application/pdf" : null);
    if (type is null)
    {
        stream.Dispose();
        return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);
    }

    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    context.Response.Headers["Content-Security-Policy"] = "sandbox; default-src 'none'";
    return Results.File(stream, type, enableRangeProcessing: true);
});

paired.MapGet("/transfers/{id:guid}", (Guid id, HttpContext context) =>
{
    var device = CurrentDevice(context);
    if (device is null)
        return Results.Unauthorized();

    var download = store.OpenDownload(id, device.Id);
    context.Response.Headers["X-Content-Type-Options"] = "nosniff";
    return download is null
        ? Results.NotFound()
        : Results.File(download.Value.Stream, ImageContentType(download.Value.Name) ?? "application/octet-stream", download.Value.Name,
            enableRangeProcessing: true);
});

paired.MapPost("/transfers/{id:guid}/delete", (
    Guid id, [FromForm] string confirm, HttpContext context) =>
{
    var device = CurrentDevice(context);
    if (device is null)
        return Results.Unauthorized();

    if (confirm != "delete")
        return Error("Подтверди удаление.", 400);

    return store.Delete(id, device.Id) ? Results.NoContent() : Results.NotFound();
});

app.Run();

Device? CurrentDevice(HttpContext context) =>
    context.Features.Get<Device>() ?? store.Authenticate(context.Request.Cookies[deviceCookie]);

static string? ImageContentType(string name) => Path.GetExtension(name).ToLowerInvariant() switch
{
    ".jpg" or ".jpeg" => "image/jpeg",
    ".png" => "image/png",
    ".webp" => "image/webp",
    ".gif" => "image/gif",
    ".avif" => "image/avif",
    ".bmp" => "image/bmp",
    ".heic" => "image/heic",
    ".heif" => "image/heif",
    ".tiff" or ".tif" => "image/tiff",
    _ => null
};

async Task<Transfer?> SaveFile(Device sender, Guid recipientId, IFormFile file, CancellationToken cancellationToken,
    Guid? shortcutRunId = null)
{
    var name = Path.GetFileName(file.FileName.Replace('\\', '/'));
    name = new string(name.Where(character => !char.IsControl(character)).Take(180).ToArray()).Trim();
    if (name is "" or "." or "..") name = "file";

    await using var source = file.OpenReadStream();
    return await store.SaveAsync(sender, recipientId, name, file.Length, source, cancellationToken,
        shortcutRunId: shortcutRunId);
}

static IResult TransferResult(Transfer? transfer) => transfer is null
    ? Error("Хранилище заполнено. Освободи место во входящих и попробуй ещё раз.", 507)
    : Results.Created($"/api/transfers/{transfer.Id}", new { transfer.Id });

static IResult Error(string message, int status) =>
    Results.Json(new { message }, statusCode: status);

internal sealed class PairedDeviceRequired;
