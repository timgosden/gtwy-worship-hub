/* Set Prep configuration.
   apiUrl: the hub's own server (server.js) stores shared data behind the team passcode.
   Leave empty to keep data in this browser only. */
window.SP = window.SP || {};
SP.CONFIG = {
  apiUrl: '/api'
};
