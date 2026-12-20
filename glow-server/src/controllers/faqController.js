// FAQs: written in admin (Online Store → FAQs), shown on the website /faqs page.
const prisma = require('../utils/db.js');

const clean = (html) => String(html || '')
    .replace(/<\s*(script|iframe|object|embed|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'\s>]*\2/gi, '$1="#"');

const order = [{ sortOrder: 'asc' }, { id: 'asc' }];
const fail = (res, code, message) => res.status(code).json({ success: false, message });

function body(b = {}) {
    const question = String(b.question || '').trim().slice(0, 300);
    const answer = clean(b.answer).trim();
    if (!question) return { error: 'Write the question' };
    if (!answer.replace(/<[^>]*>/g, '').trim()) return { error: 'Write the answer' };
    return {
        data: {
            question,
            answer,
            category: String(b.category || '').trim().slice(0, 80) || null,
            sortOrder: Number.isFinite(Number(b.sortOrder)) ? parseInt(b.sortOrder) : 0,
            isActive: b.isActive !== false,
        },
    };
}

// GET /api/faqs  (website: shown ones only)
const listFaqs = async (req, res) => {
    try {
        return res.json({ success: true, data: await prisma.faq.findMany({ where: { isActive: true }, orderBy: order, select: { id: true, question: true, answer: true, category: true } }) });
    } catch (e) {
        console.error('faqs:', e.message);
        return fail(res, 500, 'Could not load FAQs');
    }
};

// GET /api/faqs/admin/all
const listFaqsAdmin = async (req, res) => {
    try {
        return res.json({ success: true, data: await prisma.faq.findMany({ orderBy: order }) });
    } catch (e) {
        return fail(res, 500, 'Could not load FAQs');
    }
};

const createFaq = async (req, res) => {
    try {
        const { data, error } = body(req.body);
        if (error) return fail(res, 400, error);
        if (!req.body?.sortOrder) {
            const last = await prisma.faq.aggregate({ _max: { sortOrder: true } });
            data.sortOrder = (last._max.sortOrder || 0) + 1;
        }
        return res.status(201).json({ success: true, message: 'FAQ added', data: await prisma.faq.create({ data }) });
    } catch (e) {
        return fail(res, 500, 'Could not save the FAQ');
    }
};

const updateFaq = async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        const { data, error } = body(req.body);
        if (error) return fail(res, 400, error);
        return res.json({ success: true, message: 'FAQ saved', data: await prisma.faq.update({ where: { id }, data }) });
    } catch (e) {
        if (e.code === 'P2025') return fail(res, 404, 'FAQ not found');
        return fail(res, 500, 'Could not save the FAQ');
    }
};

const deleteFaq = async (req, res) => {
    try {
        await prisma.faq.delete({ where: { id: parseInt(req.params.id) } });
        return res.json({ success: true, message: 'FAQ deleted' });
    } catch (e) {
        if (e.code === 'P2025') return fail(res, 404, 'FAQ not found');
        return fail(res, 500, 'Could not delete the FAQ');
    }
};

module.exports = { listFaqs, listFaqsAdmin, createFaq, updateFaq, deleteFaq };
