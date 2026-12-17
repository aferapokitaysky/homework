using ImageMagick;

namespace Poruch.CoreApi.Services;

public sealed class InvalidAvatarImageException(string message) : Exception(message);

public sealed class AvatarImageProcessor
{
    public const int MaxUploadBytes = 5 * 1024 * 1024;
    private const int MaxDimension = 10_000;
    private const long MaxPixels = 40_000_000;
    private static readonly SemaphoreSlim DecodeSlots = new(2, 2);

    static AvatarImageProcessor()
    {
        ResourceLimits.Width = MaxDimension;
        ResourceLimits.Height = MaxDimension;
        ResourceLimits.Area = MaxPixels;
        ResourceLimits.Memory = 256 * 1024 * 1024;
        ResourceLimits.Disk = 0;
        ResourceLimits.Thread = 2;
        ResourceLimits.Time = 10;
    }

    public Task<byte[]> ProcessAsync(Stream input, CancellationToken cancellationToken) =>
        ProcessAsync(input, 512, cancellationToken);

    public Task<byte[]> ProcessCoverAsync(Stream input, CancellationToken cancellationToken) =>
        ProcessAsync(input, 1600, cancellationToken);

    private async Task<byte[]> ProcessAsync(Stream input, uint maxSize, CancellationToken cancellationToken)
    {
        await DecodeSlots.WaitAsync(cancellationToken);
        try
        {
            using var source = new MemoryStream();
            var buffer = new byte[81920];
            int read;
            while ((read = await input.ReadAsync(buffer, cancellationToken)) > 0)
            {
                if (source.Length + read > MaxUploadBytes)
                    throw new InvalidAvatarImageException("Choose an image up to 5 MB.");
                await source.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
            }

            return await Task.Run(() => Process(source.ToArray(), maxSize), cancellationToken);
        }
        finally
        {
            DecodeSlots.Release();
        }
    }

    private static byte[] Process(byte[] source, uint maxSize)
    {
        try
        {
            using var stream = new MemoryStream(source, writable: false);
            var info = new MagickImageInfo(stream);
            if (info.Format is not (MagickFormat.Jpeg or MagickFormat.Png or MagickFormat.WebP))
                throw new InvalidAvatarImageException("Choose a JPEG, PNG, or WebP image.");
            if (info.Width < 1 || info.Height < 1 || info.Width > MaxDimension || info.Height > MaxDimension ||
                (long)info.Width * info.Height > MaxPixels)
                throw new InvalidAvatarImageException("Image dimensions exceed the allowed limits.");

            using var image = new MagickImage(source, new MagickReadSettings
            {
                FrameIndex = 0,
                FrameCount = 1
            });
            image.AutoOrient();
            image.Resize(new MagickGeometry(maxSize, maxSize) { IgnoreAspectRatio = false, Greater = maxSize > 512 });
            image.Strip();
            image.Format = MagickFormat.WebP;
            image.Quality = 82;
            return image.ToByteArray();
        }
        catch (InvalidAvatarImageException)
        {
            throw;
        }
        catch (Exception exception) when (exception is MagickException or ArgumentException)
        {
            throw new InvalidAvatarImageException("The file is not a valid image.");
        }
    }
}
