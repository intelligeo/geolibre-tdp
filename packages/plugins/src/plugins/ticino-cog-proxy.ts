export function ticinoCogProxyUrl(source: string, origin: string): string {
  try {
    const url = new URL(source);
    if (
      url.origin !== "https://data.geo.ti.ch" ||
      url.username ||
      url.password ||
      !url.pathname.startsWith("/cog/")
    ) {
      return source;
    }
    const proxyUrl = new URL(`/ticino-cog/${url.pathname.slice(5)}`, origin);
    proxyUrl.search = url.search;
    proxyUrl.hash = url.hash;
    return proxyUrl.href;
  } catch {
    return source;
  }
}