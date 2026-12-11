# Third-party notices

Application logic, UI, tests and synthetic fixtures are original reference work. Libraries and PostgreSQL retain their own licenses and are not represented as independently implemented here.

| Direct dependency               | Version         | License    | Purpose                                     |
| ------------------------------- | --------------- | ---------- | ------------------------------------------- |
| pg                              | 8.23.1          | MIT        | Actual PostgreSQL client and transactions   |
| csv-parse                       | 7.0.3           | MIT        | CSV parsing                                 |
| React / React DOM               | 19.3.1          | MIT        | Browser UI                                  |
| @types/react / @types/react-dom | 19.3.3 / 19.3.0 | MIT        | Type declarations                           |
| Vite / @vitejs/plugin-react     | 8.4.2 / 6.3.1   | MIT        | Frontend build                              |
| TypeScript                      | 5.9.3           | Apache-2.0 | Type checking                               |
| Playwright                      | 1.64.1          | Apache-2.0 | Browser verification and original recording |

See [DEPENDENCY_LICENSES.json](docs/DEPENDENCY_LICENSES.json) for all 68 locked package entries, including optional platform packages. Recorded metadata contains MIT, Apache-2.0, MPL-2.0, ISC and BSD-3-Clause licenses. Lightning CSS and its optional platform bindings are MPL-2.0 build dependencies; no vendored modifications or native binaries are distributed in this source repository. Installed packages retain their notices in node_modules.

[PostgreSQL](https://www.postgresql.org/about/licence/) is run as a separate locally installed service or official container, under the PostgreSQL License. It is not bundled here. The local acceptance run reused already-installed native binaries without copying them into the public source.

Primary upstreams: [node-postgres](https://github.com/brianc/node-postgres), [CSV](https://github.com/adaltas/node-csv), [React](https://github.com/facebook/react), [Vite](https://github.com/vitejs/vite), [TypeScript](https://github.com/microsoft/TypeScript), [Playwright](https://github.com/microsoft/playwright), [Lightning CSS](https://github.com/parcel-bundler/lightningcss).

The interface uses system fonts, original CSS and text/geometric symbols. Screenshots and video show synthetic names and reserved example.invalid addresses. No customer assets, testimonials, paid fonts or stock media are included.

## Current 1.2 presentation

Current product screenshots are actual captures of original synthetic local workflows. Generated images under docs/design are labelled visual targets and are not product screenshots or browser evidence. System fonts are not redistributed. Locked dependency versions remain unchanged relative to the previous main release. Original dependency licenses and notices remain applicable.
