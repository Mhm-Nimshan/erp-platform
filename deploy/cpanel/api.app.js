// Passenger startup file for the API (cPanel > Setup Node.js App > "Application startup file": app.js).
// The runtime lives in ./app (own node_modules), so CloudLinux's managed ./node_modules symlink never collides with it.
// cwd stays the application root, which is where dotenv looks for the ".env" file holding the production settings.
process.chdir(__dirname);
require('./app/dist/main.js');
