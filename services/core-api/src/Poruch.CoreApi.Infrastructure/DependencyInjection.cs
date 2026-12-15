using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Amazon.Runtime;
using Amazon.S3;

namespace Poruch.CoreApi.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("Postgres");
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException("ConnectionStrings:Postgres must be configured.");
        }

        services.AddDbContext<AppDbContext>(options => options.UseNpgsql(connectionString));
        services.AddSingleton(TimeProvider.System);
        var avatarEndpoint = configuration["AvatarStorage:Endpoint"];
        if (Uri.TryCreate(avatarEndpoint, UriKind.Absolute, out var endpoint))
        {
            var accessKey = configuration["AvatarStorage:AccessKey"];
            var secretKey = configuration["AvatarStorage:SecretKey"];
            var region = configuration["AvatarStorage:Region"] ?? "garage";
            if (string.IsNullOrWhiteSpace(accessKey) || string.IsNullOrWhiteSpace(secretKey) ||
                string.IsNullOrWhiteSpace(configuration["AvatarStorage:Bucket"]))
                throw new InvalidOperationException("Avatar storage credentials and bucket must be configured.");

            services.AddSingleton<IAmazonS3>(_ => new AmazonS3Client(
                new BasicAWSCredentials(accessKey, secretKey),
                new AmazonS3Config
                {
                    ServiceURL = endpoint.ToString().TrimEnd('/'),
                    ForcePathStyle = true,
                    AuthenticationRegion = region
                }));
            services.AddSingleton<IAvatarObjectStore, S3AvatarObjectStore>();
        }
        else
        {
            services.AddSingleton<IAvatarObjectStore, UnavailableAvatarObjectStore>();
        }
        return services;
    }
}
