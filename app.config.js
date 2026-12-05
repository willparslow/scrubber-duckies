// The switches for Scrubber Duckies. core/ reads these; see the app template's README.
export const APP = {
  name: 'Scrubber Duckies',
  shortName: 'Duckies',
  prefix: 'sd',                 // keeps the keys the phone already has (sd.tab, sd.sound, sd.push:…)
  adminName: 'Will',
  codeWords: ['DUCK', 'SUDS', 'MOP', 'SOAP', 'FOAM', 'TOWEL', 'BROOM', 'SPONGE', 'BUBBLE', 'QUACK', 'POND', 'SPLASH'],

  space: 'shared',
  spaceWord: 'house',
  joining: 'admin-codes',
  signIn: ['google', 'email'],
  collection: 'homes',          // where the houses already live in Firestore

  tabs: [
    { id: 'today', label: 'Today', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' },
    { id: 'week', label: 'Week', icon: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>' },
    { id: 'month', label: 'Monthly', icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/></svg>' },
    { id: 'settings', label: 'Pond', icon: '<svg viewBox="0 0 24 24"><circle cx="15" cy="7.5" r="3.5"/><path d="M18.5 7.5h3l-2.5 1.8M3.5 13c0-2 2-3 4.5-2.2 2 .6 4 .6 6.5-.8 2.5 0 4 2 3 4.5-1 2.4-3.6 3.5-7 3.5-4.2 0-7-1.8-7-5z"/></svg>' },
  ],

  // The same four switches as before, so everyone's choices carry over
  push: {
    enabled: true,
    topics: {
      jobs: { label: 'Someone ticks a job off', hint: 'Including Clean Sweeps', on: true },
      oneoffs: { label: 'Someone adds a one-off job', hint: '', on: true },
      ducks: { label: 'A rare duck is unlocked', hint: 'Monthly jobs', on: true },
      levels: { label: 'The house goes up a level', hint: 'Including when you did it', on: true },
    },
  },
};
