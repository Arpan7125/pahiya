import 'dotenv/config';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createRoutes } from './core/routes.js';
import { MongoStore } from './store/mongo.js';

const config = readConfig();
const store = config.DEMO_MODE ? null : await MongoStore.connect(config.MONGODB_URI);
const { server, close } = createApp({
  store,
  routeBetween: createRoutes({ baseUrl: config.OSRM_URL }),
  trustProxyHops: config.TRUST_PROXY_HOPS,
});
server.listen(config.PORT, () => console.log(`Pahiya is on http://localhost:${config.PORT}${store ? '' : ' (demo)'}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await close();
    await store?.close();
    process.exit(0);
  });
}
