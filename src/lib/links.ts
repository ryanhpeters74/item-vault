/** eBay search limited to sold, completed listings: what comparable items actually sold for. */
export function ebaySoldSearchUrl(query: string): string {
  const q = encodeURIComponent(query.trim().replace(/\s+/g, ' '));
  return `https://www.ebay.com/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1`;
}
