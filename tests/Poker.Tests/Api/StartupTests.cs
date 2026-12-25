using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Poker.Api.Timer;

namespace Poker.Tests.Api;

public class StartupTests
{
    [Fact]
    public async Task Sin_base_de_datos_la_web_arranca_y_la_api_dice_que_aun_no_esta()
    {
        await using var server = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment("Testing");
            b.UseSetting("ConnectionStrings:Db", "Host=127.0.0.1;Port=1;Database=x;Username=x;Password=x;Timeout=1");
            b.UseSetting("Auth:DevMode", "true");
            b.UseSetting("Timer:Enabled", "false");
        });
        var c = server.CreateClient();
        c.DefaultRequestHeaders.Add("X-Dev-User", "ana@test.local");
        Assert.True((await c.GetAsync("/api/health")).IsSuccessStatusCode);
        Assert.True((await c.GetAsync("/api/config")).IsSuccessStatusCode);
        await c.GetAsync("/api/tricounts").Problem(503); // la web reintenta sola con un 503
    }

    private class CountingAwake() : KeepAwake(NullLogger<KeepAwake>.Instance)
    {
        public int Pings;
        public override Task Ping(CancellationToken ct) { Pings++; return Task.CompletedTask; }
    }

    [Fact]
    public async Task Se_mantiene_despierto_sin_partidas_y_con_niveles_muy_cortos()
    {
        var awake = new CountingAwake();
        var signal = new TimerSignal();
        var scheduler = new TimerScheduler(null!, signal, TimeProvider.System, NullLogger<TimerScheduler>.Instance, null!, awake);

        signal.Wake();
        await scheduler.Wait(null, CancellationToken.None);
        Assert.Equal(1, awake.Pings);

        await scheduler.Wait(TimeSpan.FromMilliseconds(10), CancellationToken.None);
        Assert.Equal(2, awake.Pings);
    }
}
