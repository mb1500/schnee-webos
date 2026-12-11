#!/usr/bin/env node
/**
 * Bricht ab, wenn die webOS-CLI mit einer ungeeigneten Node-Version laufen würde.
 *
 * Unter Node 22 stürzt @webos-tools/cli ab ("Unexpected token 'extends'",
 * Segfault) und setzt dabei ~/.webos/tv/novacom-devices.json auf die Vorlage
 * zurück: eingetragene Fernseher sind danach weg. Getestet läuft Node 20.
 */
'use strict';

const major = Number(process.versions.node.split('.')[0]);

if (major < 18 || major >= 22) {
  console.error(
    '\nFehler: Node ' + process.versions.node + ' ist für die webOS-CLI ungeeignet (benötigt 18–20).\n' +
    'Unter Node 22 stürzt die CLI ab und löscht dabei die eingetragenen Geräte.\n\n' +
    'Abhilfe:  nvm use      (liest .nvmrc)\n' +
    '   oder:  PATH=/usr/bin:$PATH npm run <befehl>\n'
  );
  process.exit(1);
}
