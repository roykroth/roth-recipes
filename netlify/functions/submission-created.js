// Netlify runs this on each verified form submission and opens a pull request.
exports.handler = async (event) => {
  const { payload } = JSON.parse(event.body);
  if (!['recipe', 'recipe-url'].includes(payload.form_name)) return { statusCode: 200 };
  // Ignore anything without the family code (fails closed if none is set).
  const norm = t => String(t || '').trim().toLowerCase();
  if (!norm(process.env.FAMILY_CODE) || norm(payload.data.familycode) !== norm(process.env.FAMILY_CODE)) {
    console.log('Ignored submission: wrong family code');
    return { statusCode: 200 };
  }
  const d = payload.form_name === 'recipe-url' ? await importRecipe(payload.data) : payload.data;
  const { GITHUB_TOKEN, GITHUB_REPO } = process.env;

  const gh = async (path, method = 'GET', body) => {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}${path}`, {
      method,
      headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json();
  };

  const q = s => JSON.stringify((s || '').trim());
  const list = s => (s || '').split('\n')
    .map(l => l.replace(/^\s*(?:[-*•]|\d+[.)](?=\s))\s*/, '').trim())
    .filter(Boolean).map(l => `- ${q(l)}`).join('\n');
  const slug = d.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'recipe';

  // Optional photo: copy the upload into images/
  const url = d.image?.url || (typeof d.image === 'string' && d.image);
  let image = '', photo;
  if (url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`image: ${res.status}`);
    photo = Buffer.from(await res.arrayBuffer());
    image = `${slug}-${Date.now()}.${photo[0] === 0x89 ? 'png' : 'jpg'}`;
  }

  const md = `---
layout: recipe
title: ${q(d.title)}
image: ${image}
${d.imagecredit ? `imagecredit: ${q(d.imagecredit)}\n` : ''}${['yield', 'cooktime', 'activetime'].filter(k => d[k]?.trim()).map(k => `${k}: ${q(d[k])}\n`).join('')}
ingredients:
${list(d.ingredients)}

directions:
${list(d.directions)}
---

${(d.description || '').replace(/\{(?=[{%])/g, '').trim()}
`;

  const { default_branch } = await gh('');
  const { object } = await gh(`/git/ref/heads/${default_branch}`);
  const branch = `recipe/${slug}-${Date.now()}`;
  await gh('/git/refs', 'POST', { ref: `refs/heads/${branch}`, sha: object.sha });
  if (photo) {
    await gh(`/contents/images/${image}`, 'PUT', {
      message: `Add photo for ${d.title}`, branch, content: photo.toString('base64'),
    });
  }
  await gh(`/contents/_recipes/${slug}.md`, 'PUT', {
    message: `Add ${d.title}`, branch, content: Buffer.from(md).toString('base64'),
  });
  await gh('/pulls', 'POST', {
    title: `New recipe: ${d.title}`, head: branch, base: default_branch,
    body: `Submitted by ${d.submitter || 'someone'}. Merge to publish, close to reject.`,
  });
  return { statusCode: 200 };
};

// Read the structured recipe data (schema.org JSON-LD) that most recipe sites publish.
async function importRecipe({ url, submitter }) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Not a web address');
  const res = await fetch(url, { headers: { 'User-Agent': 'RothRecipes importer' } });
  if (!res.ok) throw new Error(`Could not open ${url}: ${res.status}`);
  const html = await res.text();

  const find = node => {
    if (!node || typeof node !== 'object') return;
    if ([].concat(node['@type']).includes('Recipe')) return node;
    for (const child of Object.values(node)) {
      const hit = find(child);
      if (hit) return hit;
    }
  };
  let r;
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { r = find(JSON.parse(m[1])); } catch { /* skip bad blocks */ }
    if (r) break;
  }
  if (!r) throw new Error(`No recipe data found at ${url}`);

  const clean = t => String(t || '').replace(/<[^>]*>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n))
    .replace(/&amp;/g, '&').replace(/&(?:#x27|apos);/g, "'").replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const steps = x => !x ? [] : typeof x === 'string' ? [x]
    : Array.isArray(x) ? x.flatMap(steps)
    : x.itemListElement ? steps(x.itemListElement) : [x.text || x.name];
  const time = t => {
    const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(t || '');
    if (!m) return '';
    const mins = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
    return [mins >= 60 && `${mins / 60 | 0} hr`, mins % 60 && `${mins % 60} min`].filter(Boolean).join(' ');
  };

  return {
    submitter,
    title: clean(r.name) || 'Imported recipe',
    description: `Adapted from [the original recipe](<${new URL(url).href}>).`,
    yield: clean([].concat(r.recipeYield || []).pop()),
    cooktime: time(r.cookTime),
    activetime: time(r.prepTime),
    ingredients: [].concat(r.recipeIngredient || []).map(clean).join('\n'),
    directions: steps(r.recipeInstructions).map(clean).filter(Boolean).join('\n'),
  };
}
