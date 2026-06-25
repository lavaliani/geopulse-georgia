export const revalidate = 900;

type ForecastDay = {
  day: string;
  max: number;
  min: number;
  rainChance: number;
  label: string;
};

type WeatherSummary = {
  place: string;
  summary: string;
  currentTemp: number;
  apparentTemp: number;
  humidity: number;
  wind: number;
  forecast: ForecastDay[];
  links: { label: string; href: string }[];
};

type NewsItem = {
  title: string;
  link: string;
  source: string;
  publishedAt: string;
};

const TBILISI_LINKS = [
  {
    label: "YR თბილისი",
    href: "https://www.yr.no/nb/v%C3%A6rvarsel/daglig-tabell/2-611717/Georgia/T'bilisi/Tbilisi",
  },
  {
    label: "AccuWeather თბილისი",
    href: "https://www.accuweather.com/en/ge/tbilisi/171705/10-day-weather-forecast/171705",
  },
];

const MELAANI_LINKS = [
  {
    label: "AccuWeather მელაანი",
    href: "https://www.accuweather.com/en/ge/melaani/169136/weather-forecast/169136?type=locality",
  },
  {
    label: "YR მელაანი",
    href: "https://www.yr.no/nb/v%C3%A6rvarsel/daglig-tabell/2-613030/Georgia/Kakheti/Melaani",
  },
];

const WEATHER_CODES: Record<number, string> = {
  0: "ცა ძირითადად ნათელია",
  1: "ძირითადად მზიანია",
  2: "ცვალებადი მოღრუბლულობა",
  3: "მოღრუბლულია",
  45: "ნისლია",
  48: "ყინვიანი ნისლია",
  51: "მსუბუქი წვიმაა",
  53: "წვიმიანი ამინდია",
  55: "ძლიერი წვიმაა",
  61: "მსუბუქად წვიმს",
  63: "წვიმს",
  65: "ძლიერად წვიმს",
  71: "სუსტი თოვლია",
  73: "თოვს",
  75: "ძლიერი თოვლია",
  80: "გაივლის წვიმა",
  81: "წვიმის შეტევებია",
  82: "ძლიერი ნალექია",
  95: "ჭექა-ქუხილია",
  96: "ქუხილია სეტყვით",
  99: "ძლიერი ქუხილია სეტყვით",
};

function decodeHtml(value: string) {
  return value
    .replaceAll("<![CDATA[", "")
    .replaceAll("]]>", "")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function getTag(block: string, tag: string) {
  const match = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? decodeHtml(match[1].trim()) : "";
}

async function fetchJson<T>(url: string) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "GeoPulseGeorgia/1.0",
      accept: "application/json,text/plain,*/*",
    },
    next: { revalidate },
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return (await response.json()) as T;
}

async function fetchText(url: string) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "GeoPulseGeorgia/1.0",
      accept: "application/rss+xml,application/xml,text/xml,text/plain,*/*",
    },
    next: { revalidate },
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return response.text();
}

async function getCoordinates(name: string, fallback: { latitude: number; longitude: number }) {
  try {
    const geocoding = await fetchJson<{
      results?: Array<{ latitude: number; longitude: number }>;
    }>(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=en&format=json`,
    );

    if (geocoding.results?.[0]) {
      return geocoding.results[0];
    }
  } catch {}

  return fallback;
}

async function getWeather(
  place: string,
  coordName: string,
  fallback: { latitude: number; longitude: number },
  links: { label: string; href: string }[],
): Promise<WeatherSummary> {
  const coords = await getCoordinates(coordName, fallback);
  const weather = await fetchJson<{
    current: {
      temperature_2m: number;
      apparent_temperature: number;
      relative_humidity_2m: number;
      wind_speed_10m: number;
      weather_code: number;
    };
    daily: {
      time: string[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      precipitation_probability_max: number[];
      weather_code: number[];
    };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${coords.latitude}&longitude=${coords.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTbilisi&forecast_days=6`,
  );

  const forecast = weather.daily.time.slice(1).map((day, index) => ({
    day: new Intl.DateTimeFormat("ka-GE", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Asia/Tbilisi",
    }).format(new Date(day)),
    max: Math.round(weather.daily.temperature_2m_max[index + 1]),
    min: Math.round(weather.daily.temperature_2m_min[index + 1]),
    rainChance: Math.round(weather.daily.precipitation_probability_max[index + 1] ?? 0),
    label: WEATHER_CODES[weather.daily.weather_code[index + 1]] ?? "ამინდის განახლება მიმდინარეობს",
  }));

  return {
    place,
    summary: WEATHER_CODES[weather.current.weather_code] ?? "ამინდის განახლება მიმდინარეობს",
    currentTemp: Math.round(weather.current.temperature_2m),
    apparentTemp: Math.round(weather.current.apparent_temperature),
    humidity: weather.current.relative_humidity_2m,
    wind: Math.round(weather.current.wind_speed_10m),
    forecast,
    links,
  };
}

async function getUsdGel() {
  const rates = await fetchJson<{
    rates: Record<string, number>;
    time_last_update_utc: string;
  }>("https://open.er-api.com/v6/latest/USD");

  const gelPerUsd = rates.rates.GEL;
  const usdPerGel = 1 / gelPerUsd;

  return {
    gelPerUsd: gelPerUsd.toFixed(4),
    usdPerGel: usdPerGel.toFixed(4),
    updatedAt: rates.time_last_update_utc,
  };
}

async function getNews(feedUrl: string, limit: number) {
  const xml = await fetchText(feedUrl);
  const items = xml.match(/<item>([\s\S]*?)<\/item>/gi) ?? [];

  return items.slice(0, limit).map((item) => {
    const title = getTag(item, "title");
    const link = getTag(item, "link");
    const source = title.includes(" - ")
      ? title.split(" - ").at(-1) ?? "წყარო"
      : "წყარო";

    return {
      title: title.replace(/\s-\s[^-]+$/, "").trim(),
      link,
      source,
      publishedAt: getTag(item, "pubDate"),
    } satisfies NewsItem;
  });
}

async function loadDashboardData() {
  const [tbilisi, melaani, fx, worldNews, ukraineNews] = await Promise.allSettled([
    getWeather("თბილისი", "Tbilisi", { latitude: 41.6938, longitude: 44.8015 }, TBILISI_LINKS),
    getWeather("მელაანი", "Melaani", { latitude: 41.8776, longitude: 45.7449 }, MELAANI_LINKS),
    getUsdGel(),
    getNews("https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en", 6),
    getNews("https://news.google.com/rss/search?q=Ukraine%20war&hl=en-US&gl=US&ceid=US:en", 6),
  ]);

  return {
    weather: [tbilisi, melaani]
      .filter((entry): entry is PromiseFulfilledResult<WeatherSummary> => entry.status === "fulfilled")
      .map((entry) => entry.value),
    fx: fx.status === "fulfilled" ? fx.value : null,
    worldNews: worldNews.status === "fulfilled" ? worldNews.value : [],
    ukraineNews: ukraineNews.status === "fulfilled" ? ukraineNews.value : [],
  };
}

function formatUpdateTime(value: string) {
  return new Intl.DateTimeFormat("ka-GE", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Tbilisi",
  }).format(new Date(value));
}

function WeatherCard({ city }: { city: WeatherSummary }) {
  return (
    <article className="glass-panel rounded-[2rem] p-6 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-title eyebrow-dot mb-3">ამინდის პროგნოზი</p>
          <h2 className="text-3xl font-semibold tracking-tight">{city.place}</h2>
          <p className="mt-2 max-w-xl text-sm leading-7 text-[color:var(--muted)]">
            {city.summary}. შეგრძნების ტემპერატურა {city.apparentTemp}°C, ტენიანობა {city.humidity}%,
            ქარი {city.wind} კმ/სთ.
          </p>
        </div>
        <div className="rounded-[1.6rem] bg-[color:var(--panel-strong)] px-5 py-4 text-right">
          <div className="text-xs uppercase tracking-[0.22em] text-[color:var(--muted)]">
            ახლა
          </div>
          <div className="mt-2 text-5xl font-semibold">{city.currentTemp}°</div>
        </div>
      </div>

      <div className="mt-6 grid gap-3 md:grid-cols-5">
        {city.forecast.map((day) => (
          <div
            key={day.day}
            className="rounded-[1.4rem] border border-[color:var(--line)] bg-[color:var(--panel-strong)] p-4"
          >
            <div className="text-sm font-medium">{day.day}</div>
            <div className="mt-3 text-2xl font-semibold">{day.max}°</div>
            <div className="text-sm text-[color:var(--muted)]">{day.min}° მინ.</div>
            <div className="mt-3 text-xs leading-6 text-[color:var(--muted)]">{day.label}</div>
            <div className="mt-3 text-xs font-medium text-[color:var(--accent)]">
              ნალექის შანსი {day.rainChance}%
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        {city.links.map((link) => (
          <a
            key={link.href}
            className="action-link rounded-full border border-[color:var(--line)] bg-[color:var(--panel-strong)] px-4 py-2 text-sm font-medium"
            href={link.href}
            target="_blank"
            rel="noreferrer"
          >
            {link.label}
          </a>
        ))}
      </div>
    </article>
  );
}

function NewsSection({ title, items }: { title: string; items: NewsItem[] }) {
  return (
    <section className="glass-panel rounded-[2rem] p-6 sm:p-7">
      <p className="section-title eyebrow-dot mb-3">{title}</p>
      <div className="grid gap-3">
        {items.length > 0 ? (
          items.map((item) => (
            <a
              key={`${item.link}-${item.publishedAt}`}
              className="news-link rounded-[1.4rem] border border-[color:var(--line)] bg-[color:var(--panel-strong)] p-4"
              href={item.link}
              target="_blank"
              rel="noreferrer"
            >
              <div className="text-base font-semibold leading-7">{item.title}</div>
              <div className="mt-2 text-sm text-[color:var(--muted)]">
                {item.source}
                {item.publishedAt ? ` • ${formatUpdateTime(item.publishedAt)}` : ""}
              </div>
            </a>
          ))
        ) : (
          <div className="rounded-[1.4rem] border border-dashed border-[color:var(--line)] p-4 text-sm text-[color:var(--muted)]">
            სიახლეების ჩატვირთვა დროებით ვერ მოხერხდა.
          </div>
        )}
      </div>
    </section>
  );
}

export default async function Home() {
  const data = await loadDashboardData();

  return (
    <main className="px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-5">
        <section className="glass-panel overflow-hidden rounded-[2.4rem] px-6 py-8 sm:px-8 sm:py-10">
          <div className="grid gap-8 lg:grid-cols-[1.25fr_0.75fr]">
            <div>
              <p className="section-title eyebrow-dot mb-4">GeoPulse Georgia</p>
              <h1 className="max-w-4xl text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">
                თბილისი, მელაანი, ლარი, კრიპტო და აქტუალური მსოფლიო ამბები ერთ ეკრანზე.
              </h1>
              <p className="mt-5 max-w-3xl text-base leading-8 text-[color:var(--muted)] sm:text-lg">
                ეს გვერდი აერთიანებს ორი ლოკაციის ამინდს, დოლართან მიმართებაში ლარის მიმდინარე
                კურსს, კრიპტო ბაზარზე სწრაფ გადასვლას და ახალ ამბებს, რომლებიც ყოველდღიური
                მონიტორინგისთვის მნიშვნელოვანია.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a
                  className="action-link rounded-full bg-[color:var(--accent)] px-5 py-3 text-sm font-semibold text-white"
                  href="https://coinmarketcap.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  გახსენი CoinMarketCap
                </a>
                <a
                  className="action-link rounded-full border border-[color:var(--line)] bg-[color:var(--panel-strong)] px-5 py-3 text-sm font-semibold"
                  href="#news"
                >
                  გადადი ახალ ამბებზე
                </a>
              </div>
            </div>

            <div className="grid gap-4">
              <div className="rounded-[1.8rem] bg-[linear-gradient(135deg,var(--accent)_0%,#0f8f7d_100%)] p-5 text-white">
                <div className="text-xs uppercase tracking-[0.24em] text-white/70">FX</div>
                {data.fx ? (
                  <>
                    <div className="mt-3 text-3xl font-semibold">1 USD = {data.fx.gelPerUsd} GEL</div>
                    <div className="mt-2 text-sm text-white/80">1 GEL = {data.fx.usdPerGel} USD</div>
                    <div className="mt-4 text-xs text-white/75">
                      განახლდა {formatUpdateTime(data.fx.updatedAt)}
                    </div>
                  </>
                ) : (
                  <div className="mt-3 text-sm text-white/80">კურსის ჩატვირთვა დროებით ვერ მოხერხდა.</div>
                )}
              </div>
              <div className="rounded-[1.8rem] bg-[linear-gradient(135deg,var(--accent-2)_0%,#ef9a5e_100%)] p-5 text-white">
                <div className="text-xs uppercase tracking-[0.24em] text-white/70">კრიპტო</div>
                <div className="mt-3 text-2xl font-semibold">CoinMarketCap ერთი დაკლიკებით</div>
                <div className="mt-2 text-sm leading-7 text-white/80">
                  სწრაფი გადასასვლელი გლობალური კრიპტო ბაზრის მონიტორინგისთვის.
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-5">
          {data.weather.length > 0 ? (
            data.weather.map((city) => <WeatherCard key={city.place} city={city} />)
          ) : (
            <div className="glass-panel rounded-[2rem] p-6 text-sm text-[color:var(--muted)]">
              ამინდის სერვისებიდან ინფორმაციის მიღება დროებით ვერ მოხერხდა.
            </div>
          )}
        </section>

        <section id="news" className="grid gap-5 lg:grid-cols-2">
          <NewsSection title="მსოფლიოში მიმდინარე ახალი ამბები" items={data.worldNews} />
          <NewsSection title="უკრაინის ომი: მიმდინარე ინფორმაცია" items={data.ukraineNews} />
        </section>
      </div>
    </main>
  );
}
