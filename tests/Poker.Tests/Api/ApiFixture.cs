using Poker.Api.Timer;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Poker.Api.Data;
using Testcontainers.PostgreSql;

namespace Poker.Tests.Api;

/// <summary>Arranca un Postgres real en Docker (Testcontainers) y la API en memoria contra él.</summary>
public class ApiFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _db = new PostgreSqlBuilder("postgres:17-alpine").Build();
    public WebApplicationFactory<Program> Factory { get; private set; } = null!;
    /// <summary>Quien puede tocarlo todo en sus grupos.</summary>
    public const string AdminEmail = "admin@test.local";
    /// <summary>Apunta los avisos en vez de mandarlos.</summary>
    public FakePush Push { get; } = new();
    public string ConnectionString => _db.GetConnectionString();

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    public async Task InitializeAsync()
    {
        await _db.StartAsync();
        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing");
            b.UseSetting("ConnectionStrings:Db", _db.GetConnectionString());
            b.UseSetting("Auth:DevMode", "true");
            b.UseSetting("Timer:Enabled", "false");
            b.UseSetting("Auth:AdminEmail", AdminEmail);
            b.ConfigureServices(s => s.AddSingleton<IPushSender>(Push));
        });
        await Factory.Services.GetRequiredService<DatabaseSetup>().Ready; // aplica las migraciones
    }

    public HttpClient Client(string email)
    {
        var c = Factory.CreateClient();
        c.DefaultRequestHeaders.Add("X-Dev-User", email);
        return c;
    }

    public T Service<T>(Func<IServiceProvider, T> get)
    {
        using var scope = Factory.Services.CreateScope();
        return get(scope.ServiceProvider);
    }

    public async Task<TResult> Db<TResult>(Func<AppDbContext, Task<TResult>> query)
    {
        using var scope = Factory.Services.CreateScope();
        return await query(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    public async Task DisposeAsync()
    {
        await Factory.DisposeAsync();
        await _db.DisposeAsync();
    }
}

[CollectionDefinition("api")]
public class ApiCollection : ICollectionFixture<ApiFixture>;

public static class HttpExtensions
{
    public static async Task<T> Ok<T>(this Task<HttpResponseMessage> request)
    {
        var response = await request;
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
        return JsonSerializer.Deserialize<T>(body, ApiFixture.Json)!;
    }

    public static Task<HttpResponseMessage> Post<T>(this HttpClient c, string url, T body) => c.PostAsJsonAsync(url, body, ApiFixture.Json);
    public static Task<HttpResponseMessage> Put<T>(this HttpClient c, string url, T body) => c.PutAsJsonAsync(url, body, ApiFixture.Json);

    public static async Task<string> Problem(this Task<HttpResponseMessage> request, int status)
    {
        var response = await request;
        var body = await response.Content.ReadAsStringAsync();
        Assert.True((int)response.StatusCode == status, $"Esperaba {status} y llegó {(int)response.StatusCode}: {body}");
        return body;
    }
}

public class FakePush : IPushSender
{
    public System.Collections.Concurrent.ConcurrentQueue<(string To, PushMessage Message)> Sent { get; } = [];
    public string? PublicKey => "test";
    public Task<PushResult> Send(Poker.Api.Domain.Device device, PushMessage message, CancellationToken ct)
    {
        Sent.Enqueue((device.AccountEmail, message));
        return Task.FromResult(PushResult.Sent);
    }
}
