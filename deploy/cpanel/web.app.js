// Passenger startup file for the web app (cPanel > Setup Node.js App > "Application startup file": app.js).
// ./app is the Next.js "standalone" output; its server.js reads PORT/HOSTNAME, which Passenger supplies.
require('./app/apps/web/server.js');
