using System.Globalization;
using System.Xml.Linq;

namespace Poker.Api.Api;

/// <summary>
/// Cambios del día del Banco Central Europeo, para gastos en otra moneda. Se piden desde aquí y no desde el móvil, y solo cuando alguien
/// elige otra moneda. Si no contesta, no pasa nada: el cambio se puede escribir a mano.
/// </summary>
public class ExchangeRates(IHttpClientFactory http, TimeProvider time, ILogger<ExchangeRates> log)
{
    private const string Source = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
    private readonly SemaphoreSlim _one = new(1, 1);
    private RatesDto _last = new(null, []);
    private DateTimeOffset _until;

    public async Task<RatesDto> Get()
    {
        if (time.GetUtcNow() < _until) return _last;
        await _one.WaitAsync();
        try
        {
            if (time.GetUtcNow() < _until) return _last;
            using var client = http.CreateClient();
            client.Timeout = TimeSpan.FromSeconds(6);
            client.MaxResponseContentBufferSize = 200_000;
            _last = Parse(await client.GetStringAsync(Source));
            _until = time.GetUtcNow().AddHours(6);
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "Sin cambios de moneda");
            _until = time.GetUtcNow().AddMinutes(5); // se queda lo último que se supo
        }
        finally
        {
            _one.Release();
        }
        return _last;
    }

    public static RatesDto Parse(string xml)
    {
        var cubes = XDocument.Parse(xml).Descendants().Where(e => e.Name.LocalName == "Cube").ToList();
        return new RatesDto(cubes.Select(c => (string?)c.Attribute("time")).FirstOrDefault(t => t is not null),
            cubes.Where(c => c.Attribute("currency") is not null && c.Attribute("rate") is not null)
                .ToDictionary(c => c.Attribute("currency")!.Value, c => decimal.Parse(c.Attribute("rate")!.Value, CultureInfo.InvariantCulture)));
    }
}
