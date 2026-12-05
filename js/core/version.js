/* SPDX-License-Identifier: Unlicense
 * Programmname, Version und Repository – einzige Quelle für UI und alle Exporte.
 * Bei einem Release: Version hier, in package.json und in CHANGELOG.md anheben (npm run check-version).
 */
(function (g) {
  'use strict';
  const RM = (g.RM = g.RM || {});
  RM.APP = {
    name: 'astralAPNOE',
    version: '0.1.0',
    repo: 'https://github.com/cgdd-code/astralAPNOE',
    license: 'Unlicense',
    signature() { return `${this.name} ${this.version} – ${this.repo}`; },
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
