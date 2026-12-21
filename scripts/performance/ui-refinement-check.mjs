// Run through the installed Playwright browser in an isolated context.
export default async function checkRefinement(page, url = 'http://127.0.0.1:3011') {
  const context = await page.context().browser().newContext({viewport:{width:1440,height:960}});
  const p = await context.newPage(), checks = [], errors = [];
  p.on('pageerror', error => errors.push(error.message));
  const check = (value, name) => { if (!value) throw new Error(name); checks.push(name); };
  const screenshot = name => p.screenshot({animations:'disabled',path:`./data/private/ui-refinement/final-${name}.png`});
  let viewsRequested = 0;
  p.on('request', request => { if (new URL(request.url()).pathname === '/api/genome/view') viewsRequested++; });
  try {
    await p.goto(url); await p.locator('canvas').waitFor();
    await p.getByRole('button',{name:'Toggle exploration filters'}).click();
    await p.getByLabel('Publication affiliation',{exact:true}).selectOption('vu');
    await p.waitForTimeout(1200);
    await p.evaluate(() => { window.__refinementCanvas = document.querySelector('canvas'); });
    const before = viewsRequested;
    await p.getByRole('button',{name:'Enter presentation mode'}).focus();
    await p.keyboard.press('p');
    await p.getByRole('button',{name:'Exit presentation mode'}).waitFor();
    check(!await p.getByRole('navigation',{name:'Research views'}).isVisible(),'Presentation hides navigation');
    const bounds = await p.locator('canvas').boundingBox();
    check(bounds.x === 0 && bounds.y === 0 && bounds.width === 1440 && bounds.height === 960,'Presentation uses the full viewport');
    check(await p.evaluate(() => document.querySelector('canvas') === window.__refinementCanvas),'Presentation retains the same WebGL canvas');
    await screenshot('presentation');
    await p.keyboard.press('Escape');
    check(await p.getByLabel('Publication affiliation',{exact:true}).inputValue() === 'vu','Presentation preserves filters');
    check(viewsRequested === before,'Presentation makes no new graph request');
    check(await p.getByRole('button',{name:'Enter presentation mode'}).evaluate(el=>el===document.activeElement),'Escape restores keyboard focus');
    await p.getByLabel('Publication affiliation',{exact:true}).selectOption('all');
    await p.keyboard.press('Meta+k');
    const search = p.getByRole('combobox',{name:'Search researcher names'});
    await search.fill('p');
    check(!await p.locator('.is-presenting').count(),'Typing p does not enter presentation');
    await search.fill('Xiongwen Chen');
    await p.getByRole('option').filter({hasText:'Xiongwen Chen'}).first().click();
    const profile = p.getByRole('complementary',{name:'Researcher profile'});
    await profile.waitFor();
    check(await p.getByRole('button',{name:'Close researcher profile'}).evaluate(el=>el===document.activeElement),'Profile receives keyboard focus');
    check((await profile.innerText()).includes('Current employment is not verified.'),'Historical affiliation warning stays visible');
    const tabs = await p.getByRole('tablist',{name:'Researcher details'}).boundingBox();
    check(tabs.y + tabs.height < 960,'Profile tabs fit in the desktop viewport');
    await screenshot('profile');
    await p.getByRole('tab',{name:/Publications/}).focus(); await p.keyboard.press('ArrowRight');
    check(await p.getByRole('tab',{name:/Coauthors/}).getAttribute('aria-selected') === 'true','Profile tabs support keyboard navigation');
    await p.getByRole('button',{name:'Enter presentation mode'}).click();
    check(!await profile.isVisible(),'Presentation hides but retains the selected profile');
    await p.keyboard.press('Meta+k');
    await search.waitFor();
    check(await search.evaluate(el=>el===document.activeElement),'Search shortcut exits presentation and focuses search');
    check(await profile.isVisible(),'Selected profile returns after presentation');
    await p.keyboard.press('Escape');
    await p.getByRole('button',{name:'Close researcher profile'}).click();
    await p.keyboard.press('Escape');
    await screenshot('connectome');
    for (const [name,title] of [['Collaboration atlas','Collaboration atlas'],['Global footprint','Global footprint'],['Evolution','Publication timeline'],['Discovery','Interdisciplinary discovery']]) {
      await p.getByRole('link',{name,exact:true}).click();
      await p.getByRole('heading',{name:title,exact:true}).waitFor();
      await p.waitForTimeout(450);
      checks.push(`${name} navigation`);
      await screenshot(name.toLowerCase().replaceAll(' ','-'));
    }
    const analysis = p.getByRole('combobox',{name:'Intelligence analysis'});
    check((await analysis.boundingBox()).width >= 340,'Desktop Discovery mode selector is readable');
    for (const mode of ['similar','connectors','concentrations']) {
      await analysis.selectOption(mode); await p.locator('.paper-list article').first().waitFor();
      checks.push(`${mode} publication evidence`);
    }
    await analysis.selectOption('mentors');
    await p.getByLabel('Mentor research interest',{exact:true}).fill('zz-no-such-topic');
    await p.getByText(/No supported leads match/).waitFor(); checks.push('Honest mentor empty state');
    await p.getByRole('link',{name:'Latest research',exact:true}).click();
    await p.getByRole('heading',{name:'Latest research',exact:true}).waitFor();
    await p.getByRole('button',{name:'Search publication titles, researchers and topics'}).click();
    check(await p.locator('#publication-search').evaluate(el=>el===document.activeElement),'Latest header control focuses publication search');
    check(await p.locator('#publication-search').evaluate(el=>getComputedStyle(el).outlineStyle==='none'),'Search uses one container focus indicator');
    await p.locator('#publication-search').fill('epilepsy');
    await p.waitForFunction(()=>[...document.querySelectorAll('article h2')].some(el=>el.textContent.toLowerCase().includes('epilepsy')));
    checks.push('Latest publication search');
    await p.locator('#publication-search').fill('');
    await p.getByLabel('Publication discipline',{exact:true}).selectOption('https://openalex.org/fields/17');
    await p.getByLabel('Publication period',{exact:true}).selectOption('0');
    await p.getByLabel('Publication order',{exact:true}).selectOption('oldest');
    await p.waitForTimeout(700);
    check(await p.locator('article h2 a').count()>0,'Latest filters and chronological order');
    await p.locator('details summary').first().click();
    check((await p.locator('body').innerText()).includes('Unavailable timestamps are not inferred'),'Date evidence preserves unknown timestamps');
    check((await p.getByRole('group',{name:'Publication affiliation legend'}).innerText()).includes('Unresolved'),'Affiliation legend distinguishes unresolved bylines');
    await p.getByRole('button',{name:'Reset filters',exact:true}).click();
    check(await p.getByLabel('Publication period',{exact:true}).inputValue()==='90' && await p.getByLabel('Publication discipline',{exact:true}).inputValue()==='all','Latest reset restores default filters');
    await screenshot('latest');
    await p.goto(url+'/about'); await screenshot('about');
    check((await p.locator('body').innerText()).includes('The public contact is intentionally unconfigured'),'Legal safeguards remain accessible');
    check(!errors.length,'No desktop runtime errors');
    await p.setViewportSize({width:390,height:844});
    for (const [name,path] of [['connectome','/'],['atlas','/atlas#atlas'],['footprint','/atlas#footprint'],['evolution','/atlas#evolution'],['discovery','/atlas#discovery'],['latest','/latest'],['about','/about']]) {
      await p.goto(url+path); await p.waitForTimeout(650);
      check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${name} mobile has no horizontal overflow`);
      if(name==='discovery') {
        const widths=await p.getByRole('combobox',{name:'Intelligence analysis'}).evaluate(e=>({control:e.clientWidth,container:e.parentElement.clientWidth}));
        check(widths.control>=widths.container-24,'Mobile Discovery selector uses its available width');
      }
      await screenshot('mobile-'+name);
    }
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.goto(url); await p.locator('canvas').waitFor();
    await p.getByRole('button',{name:'Enter presentation mode'}).click();
    check(await p.getByRole('button',{name:'Exit presentation mode'}).isVisible(),'Mobile reduced-motion presentation can be exited');
    await p.keyboard.press('Escape');
    check(!errors.length,'No mobile runtime errors');
    return {checks,errors,url,viewport:{desktop:[1440,960],mobile:[390,844]},screenshotDirectory:'data/private/ui-refinement'};
  } finally { await context.close(); }
}
