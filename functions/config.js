// Settings for the notification sender. Keep in step with app.config.js.
module.exports = {
  // Must match the Firestore database's location. europe-west2 = London.
  REGION: 'europe-west2',

  // Where the app lives, so tapping a notification opens it
  APP_URL: 'https://willparslow.github.io/scrubber-duckies/',

  // Same as APP.space and APP.collection
  SPACE: 'shared',
  COLLECTION: 'homes',

  // Which kinds of notification this app sends (see notify.js):
  ACTIVITY: true,     // when a house changes: jobs ticked off, one-offs added, rare ducks, level ups
  REMINDERS: false,   // checked once an hour (none written yet)
  TIME_ZONE: 'Europe/London',
};
