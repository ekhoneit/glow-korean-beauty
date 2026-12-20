// Store policies (Terms, Privacy, Return & Refund, Shipping): written in admin, shown on the website.
const prisma = require('../utils/db.js');

// the pages the website has; their titles are only the defaults the admin can rename
const POLICIES = [
    { slug: 'terms', title: 'Terms & Conditions' },
    { slug: 'privacy-policy', title: 'Privacy Policy' },
    { slug: 'return-policy', title: 'Return & Refund Policy' },
    { slug: 'shipping-policy', title: 'Shipping Policy' },
];
const SLUGS = POLICIES.map((p) => p.slug);

// the editor writes HTML: drop scripts, frames, inline handlers and javascript: links
const clean = (html) => String(html || '')
    .replace(/<\s*(script|iframe|object|embed|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'\s>]*\2/gi, '$1="#"');

const hasText = (html) => String(html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0;

async function all() {
    const rows = await prisma.storePolicy.findMany();
    return POLICIES.map((p) => {
        const r = rows.find((x) => x.slug === p.slug);
        return {
            slug: p.slug,
            title: r?.title || p.title,
            content: r?.content || '',
            isPublished: r ? r.isPublished : true,
            updatedAt: r?.updatedAt || null,
            updatedBy: r?.updatedBy || null,
        };
    });
}

// GET /api/policies          public: published policies that have text (footer links)
// GET /api/policies?all=1    admin list (needs auth, see routes)
const listPolicies = async (req, res) => {
    try {
        const list = await all();
        const pub = list.filter((p) => p.isPublished && hasText(p.content)).map(({ slug, title, updatedAt }) => ({ slug, title, updatedAt }));
        return res.json({ success: true, data: pub });
    } catch (e) {
        console.error('policies:', e.message);
        return res.status(500).json({ success: false, message: 'Could not load policies' });
    }
};

const listPoliciesAdmin = async (req, res) => {
    try {
        return res.json({ success: true, data: await all() });
    } catch (e) {
        console.error('policies admin:', e.message);
        return res.status(500).json({ success: false, message: 'Could not load policies' });
    }
};

// GET /api/policies/:slug    public page
const getPolicy = async (req, res) => {
    try {
        const { slug } = req.params;
        if (!SLUGS.includes(slug)) return res.status(404).json({ success: false, message: 'Policy not found' });
        const p = (await all()).find((x) => x.slug === slug);
        if (!p.isPublished || !hasText(p.content)) return res.status(404).json({ success: false, message: 'Policy not found' });
        return res.json({ success: true, data: { slug: p.slug, title: p.title, content: p.content, updatedAt: p.updatedAt } });
    } catch (e) {
        console.error('policy:', e.message);
        return res.status(500).json({ success: false, message: 'Could not load the policy' });
    }
};

// PUT /api/policies/:slug { title, content, isPublished }
const savePolicy = async (req, res) => {
    try {
        const { slug } = req.params;
        const def = POLICIES.find((p) => p.slug === slug);
        if (!def) return res.status(404).json({ success: false, message: 'Policy not found' });
        const title = String(req.body?.title || '').trim().slice(0, 150) || def.title;
        const content = clean(req.body?.content);
        const isPublished = req.body?.isPublished !== false;
        const updatedBy = req.user?.name || req.user?.email || null;
        const row = await prisma.storePolicy.upsert({
            where: { slug },
            create: { slug, title, content, isPublished, updatedBy },
            update: { title, content, isPublished, updatedBy },
        });
        return res.json({ success: true, message: `${row.title} saved`, data: row });
    } catch (e) {
        console.error('policy save:', e.message);
        return res.status(500).json({ success: false, message: 'Could not save the policy' });
    }
};

module.exports = { listPolicies, listPoliciesAdmin, getPolicy, savePolicy };
