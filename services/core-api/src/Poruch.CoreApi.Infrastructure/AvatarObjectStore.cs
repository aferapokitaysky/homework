using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.Extensions.Configuration;

namespace Poruch.CoreApi.Infrastructure;

public interface IAvatarObjectStore
{
    Task PutAsync(string key, byte[] content, CancellationToken cancellationToken);
    Task<byte[]?> GetAsync(string key, CancellationToken cancellationToken);
    Task DeleteAsync(string key, CancellationToken cancellationToken);
}

public sealed class S3AvatarObjectStore(IAmazonS3 client, IConfiguration configuration) : IAvatarObjectStore
{
    private readonly string bucket = configuration["AvatarStorage:Bucket"]
        ?? throw new InvalidOperationException("AvatarStorage:Bucket must be configured.");

    public async Task PutAsync(string key, byte[] content, CancellationToken cancellationToken)
    {
        await using var stream = new MemoryStream(content, writable: false);
        await client.PutObjectAsync(new PutObjectRequest
        {
            BucketName = bucket,
            Key = key,
            InputStream = stream,
            ContentType = "image/webp",
            AutoCloseStream = false
        }, cancellationToken);
    }

    public async Task<byte[]?> GetAsync(string key, CancellationToken cancellationToken)
    {
        try
        {
            using var response = await client.GetObjectAsync(bucket, key, cancellationToken);
            if (response.ContentLength is < 0 or > 2_000_000)
                throw new InvalidOperationException("Stored avatar size is invalid.");

            await using var output = new MemoryStream((int)response.ContentLength);
            await response.ResponseStream.CopyToAsync(output, cancellationToken);
            if (output.Length > 2_000_000)
                throw new InvalidOperationException("Stored avatar size is invalid.");
            return output.ToArray();
        }
        catch (AmazonS3Exception exception) when (exception.StatusCode == System.Net.HttpStatusCode.NotFound)
        {
            return null;
        }
    }

    public async Task DeleteAsync(string key, CancellationToken cancellationToken) =>
        await client.DeleteObjectAsync(bucket, key, cancellationToken);
}
