import { openDirector } from './director.mjs';
const { browser, page } = await openDirector({ width: 640, height: 360 });
console.log(await page.evaluate(() => { const T = window.__T; T.level('L5'); T.possess('gregory'); const g = window.__SHELL__.game; return [g.controlled.name, g.controlled.pos.toArray(), g.state, g.menus.screen]; }));
await browser.close();
