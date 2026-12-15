namespace Poruch.CoreApi.Infrastructure;

public sealed class UnavailableAvatarObjectStore : IAvatarObjectStore
{
    public Task PutAsync(string key, byte[] content, CancellationToken cancellationToken) =>
        Task.FromException(new InvalidOperationException("Avatar storage is not configured."));

    public Task<byte[]?> GetAsync(string key, CancellationToken cancellationToken) =>
        Task.FromException<byte[]?>(new InvalidOperationException("Avatar storage is not configured."));

    public Task DeleteAsync(string key, CancellationToken cancellationToken) =>
        Task.FromException(new InvalidOperationException("Avatar storage is not configured."));
}
