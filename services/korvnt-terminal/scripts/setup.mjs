import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import {
  setupPrivate,
  privatePath,
  defaultDir,
  provisionSource,
  disableSource,
  managedGrant,
  configureOrganization,
} from '../server/setup.mjs';
import { openStore } from '../server/store.mjs';
const { values } = parseArgs({
  options: {
    fixture: { type: 'boolean' },
    'data-dir': { type: 'string' },
    port: { type: 'string' },
    source: { type: 'boolean' },
    org: { type: 'string' },
    asset: { type: 'string', multiple: true },
    name: { type: 'string' },
    grant: { type: 'boolean' },
    revoke: { type: 'boolean' },
    subject: { type: 'string' },
    role: { type: 'string' },
    expires: { type: 'string' },
    configure: { type: 'string' },
    'disable-source': { type: 'string' },
  },
});
try {
  if (values.grant || values.revoke || values.configure || values['disable-source']) {
    const store = openStore(privatePath(values['data-dir'] || defaultDir(false)));
    try {
      if (values['disable-source']) disableSource(store, values.org, values['disable-source']);
      else if (values.configure)
        configureOrganization(store, values.org, JSON.parse(readFileSync(values.configure, 'utf8')));
      else
        managedGrant(store, {
          org: values.org,
          subject: values.subject,
          role: values.role,
          expires: values.expires,
          revoke: values.revoke,
        });
      console.log('Local workspace change recorded.');
    } finally {
      store.close();
    }
  } else if (values.source) {
    const dir = privatePath(values['data-dir'] || defaultDir(false)),
      store = openStore(dir);
    try {
      const source = provisionSource(
        store,
        values.org,
        values.asset || [],
        String(values.name || 'Owned event source').slice(0, 100),
        Date.now(),
      );
      const path = join(dir, source.id + '.json');
      writeFileSync(path, JSON.stringify(source, null, 2), { flag: 'wx', mode: 0o600 });
      console.log('Source handoff saved in ' + path);
    } finally {
      store.close();
    }
  } else {
    const result = await setupPrivate({ dataDir: values['data-dir'], fixture: !!values.fixture });
    console.log(
      'Private ' + result.kind + ' workspace prepared. Credentials are stored in ' + result.credentialsFile,
    );
  }
} catch (e) {
  console.error(
    'Setup could not finish. ' + (e.code || 'Check the selected private directory and setup options.'),
  );
  process.exitCode = 1;
}
