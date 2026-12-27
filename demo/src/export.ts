// "Exportar Excel": the app's button asks the server for /api/export. Here that request (and only
// that one) is answered in the page, by the same code; it never leaves the browser.
const excel = () => import("@/app/api/export/route");

/** After opening, with the page idle: that way exporting works even offline. */
export const prepareExport = () => void setTimeout(() => excel().catch(() => {}), 1500);

export function installExport() {
  const network = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (typeof input !== "string" || !input.startsWith("/api/export?")) return network(input, init);
    const { GET } = await excel();
    return GET(new Request(new URL(input, window.location.origin)));
  };
}
