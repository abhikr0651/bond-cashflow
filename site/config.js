// The only settings you need to edit. This file is also read by the page that clients open.
window.BOND_CONFIG = {
  // Looks up each ISIN on NSDL's public bond site, straight from the RM's browser. When false, only desk-checked and government bonds can be shared.
  nsdlLive: true,
  // Unlisted bonds. 'lock': the RM can calculate, but every client output is off. 'confirm': the RM can share it after a tick.
  unlistedSharing: 'lock',
  // Days since the NSDL bond file was made, and since the default list was last confirmed as NSDL's newest: after the first the RM has to tick, after the second sharing is off.
  askAfterDays: 5,
  lockAfterDays: 15,
  disclaimer: 'Investments in securities market are subject to market risks, read all the related documents carefully before investing.'
};
