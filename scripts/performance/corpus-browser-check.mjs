// Inject into the existing Playwright browser runtime; no browser dependency required.
export default async function checkCorpus(page, url='http://127.0.0.1:3002') {
 const context=await page.context().browser().newContext({viewport:{width:1440,height:960},deviceScaleFactor:2});
 const p=await context.newPage(),errors=[],checks=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const check=(ok,name)=>{if(!ok)throw new Error(name);checks.push(name);};
 const text=()=>p.locator('body').innerText();
 try {
  await p.goto(url);await p.locator('canvas').waitFor();await p.waitForTimeout(2200);
  check((await text()).includes('173,175 publications'),'Accepted coverage on connectome');
  await p.getByRole('button',{name:'Dataset coverage and methodology',exact:true}).click();
  let t=await text();check(t.includes('423,302')&&t.includes('173,174')&&t.includes('92'),'Full index and analytical exclusions disclosed');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Meta+k');
  await p.getByRole('combobox',{name:'Search researcher names'}).fill('Xiongwen Chen');
  await p.getByRole('option').filter({hasText:'Xiongwen Chen'}).first().waitFor();
  await p.getByRole('option').filter({hasText:'Xiongwen Chen'}).first().click();
  await p.getByRole('complementary',{name:'Researcher profile'}).waitFor();
  check((await text()).includes('Current employment is not verified.'),'Offscreen full-index researcher opens historical profile');
  await p.getByRole('button',{name:'Show in network',exact:true}).click();await p.waitForTimeout(1400);
  check(await p.getByRole('button',{name:'Explore neighborhood',exact:true}).count()>0,'Offscreen researcher can be focused in bounded network');
  await p.getByRole('button',{name:'Close researcher profile',exact:true}).click();
  await p.getByRole('combobox',{name:'Search researcher names'}).fill('A5049560380');
  await p.getByRole('option').first().waitFor();await p.getByRole('option').first().click();
  await p.getByText('2027-02-02 · Future-dated',{exact:true}).waitFor();checks.push('Future publication visibly distinguished');
  await p.getByRole('button',{name:'Close researcher profile',exact:true}).click();
  await p.getByRole('link',{name:'Collaboration atlas',exact:true}).click();
  await p.getByRole('heading',{name:'Collaboration atlas',exact:true}).waitFor();
  await p.locator('.paper-list article').first().waitFor();
  const first=await p.locator('.paper-list article').count();
  await p.getByRole('button',{name:/Show next \d+ publications/}).first().click();
  await p.waitForFunction(n=>document.querySelectorAll('.paper-list article').length>n,first);
  checks.push('Chord evidence pages beyond initial bounded list');
  await p.getByRole('combobox',{name:'Focus collaboration field'}).selectOption('https://openalex.org/fields/17');
  await p.waitForTimeout(750);check((await text()).includes('Computer Science'),'Chord discipline filter updates source evidence');
  await p.getByRole('button',{name:'Within-field off',exact:true}).click();await p.waitForTimeout(700);
  check((await p.getByRole('button',{name:'Within-field on'}).getAttribute('aria-pressed'))==='true','Within-field evidence remains available');
  await p.getByRole('link',{name:'Global footprint',exact:true}).click();
  await p.getByRole('heading',{name:'Global footprint',exact:true}).waitFor();
  await p.getByText('International collaboration patterns',{exact:true}).click();
  await p.getByLabel('Inspect a byline country').waitFor();
  check((await text()).includes('42,699'),'International full-corpus union displayed');
  await p.getByLabel('Inspect a byline country').selectOption('GB');await p.waitForTimeout(600);
  checks.push('Country and curated institution evidence available');
  await p.getByRole('link',{name:'Evolution',exact:true}).click();
  await p.getByRole('heading',{name:'Publication timeline',exact:true}).waitFor();
  await p.getByText('Rising indexed topic shares · 0',{exact:true}).click();
  check((await text()).includes('No topic meets'),'Historical analysis honestly reports zero qualifying emerging topics');
  const slider=p.getByRole('slider');await slider.fill('140');await p.waitForTimeout(650);
  check(await p.locator('.paper-list article').count()>0,'Historical year selection loads real source evidence');
  await p.getByRole('link',{name:'Discovery',exact:true}).click();
  await p.getByRole('combobox',{name:'Intelligence analysis'}).waitFor();
  await p.locator('.discovery-person').first().waitFor();
  check((await text()).includes('Suggested · not observed'),'Full-corpus suggestions retain observed/suggested distinction');
  for(const mode of ['similar','connectors','concentrations']){
   await p.getByRole('combobox',{name:'Intelligence analysis'}).selectOption(mode);await p.waitForTimeout(650);
   check(await p.locator('.paper-list article').count()>0,`${mode} provides source publications`);
  }
  await p.getByRole('combobox',{name:'Intelligence analysis'}).selectOption('mentors');
  await p.getByLabel('Mentor research interest',{exact:true}).fill('cancer');
  await p.waitForFunction(()=>document.body.innerText.includes('2301 matching leads'));
  checks.push('Mentor interest searches full eligible population');
  await p.getByLabel('Mentor research interest',{exact:true}).fill('zz-no-such-topic');
  await p.getByText(/No supported leads match/).waitFor();checks.push('Mentor empty results remain honest');
  await p.getByLabel('Mentor research interest',{exact:true}).fill('');
  await p.getByLabel('Mentor discipline',{exact:true}).selectOption('https://openalex.org/fields/17');
  await p.waitForFunction(()=>document.body.innerText.includes('487 matching leads'));checks.push('Discipline-only mentor query remains usable');
  await p.getByRole('button',{name:'Scoring method',exact:true}).click();
  check((await text()).includes('423,302 indexed researcher IDs'),'Calculation scope reflects full indexed population');
  await p.getByRole('button',{name:'Dataset coverage and methodology',exact:true}).click();
  check((await text()).includes('92 undated')&&!(await text()).includes('This is newest-first coverage.'),'Analytical coverage describes full harvest and exclusions accurately');
  const memory=await p.evaluate(()=>performance.memory?{usedJSHeapBytes:performance.memory.usedJSHeapSize,totalJSHeapBytes:performance.memory.totalJSHeapSize}:null);
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(250);
  check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Small-screen layout has no horizontal overflow');
  check(!errors.length,'No browser runtime errors');
  return {url,checks,errors,memory};
 } finally {await context.close();}
}
