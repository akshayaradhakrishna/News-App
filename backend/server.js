require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 3000;
const GNEWS_API_KEY = process.env.GNEWS_API_KEY;
const GNEWS_BASE_URL = 'https://gnews.io/api/v4';

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(helmet());
app.use(cors());
app.use(express.json());

// Rate limiting - protect your API key from abuse
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api/', limiter);

// ─── Validation ───────────────────────────────────────────────────────────────
const VALID_CATEGORIES = ['general', 'world', 'nation', 'business', 'technology', 'entertainment', 'sports', 'science', 'health'];
const VALID_LANGS = ['en', 'ar', 'zh', 'nl', 'fr', 'de', 'el', 'he', 'hi', 'it', 'ja', 'ml', 'mr', 'no', 'pt', 'ro', 'ru', 'es', 'sv', 'ta', 'te', 'uk'];

function validateApiKey() {
  if (!GNEWS_API_KEY || GNEWS_API_KEY === 'YOUR_GNEWS_API_KEY_HERE') {
    throw new Error('GNEWS_API_KEY is not configured. Please set it in your .env file.');
  }
}

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /api/health
 * Health check endpoint
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'GNews Backend is running',
    apiKeyConfigured: !!(GNEWS_API_KEY && GNEWS_API_KEY !== 'YOUR_GNEWS_API_KEY_HERE'),
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/top-headlines
 * Fetch top headlines by category
 * Query params: category, lang, country, max, page
 */
app.get('/api/top-headlines', async (req, res) => {
  try {
    validateApiKey();

    const {
      category = 'general',
      lang = 'en',
      country = 'us',
      max = 10,
      page = 1,
    } = req.query;

    // Validate category
    if (!VALID_CATEGORIES.includes(category)) {
      return res.status(400).json({
        error: `Invalid category. Valid options: ${VALID_CATEGORIES.join(', ')}`,
      });
    }

    const response = await axios.get(`${GNEWS_BASE_URL}/top-headlines`, {
      params: {
        category,
        lang,
        country,
        max: Math.min(parseInt(max), 10), // GNews free tier max is 10
        page: parseInt(page),
        apikey: GNEWS_API_KEY,
      },
    });

    const { totalArticles, articles } = response.data;

    res.json({
      success: true,
      totalArticles,
      articles: articles.map(normalizeArticle),
      category,
      page: parseInt(page),
    });
  } catch (error) {
    handleError(error, res);
  }
});

/**
 * GET /api/search
 * Search for articles by keyword
 * Query params: q, lang, country, max, page, from, to, in, sortby
 */
app.get('/api/search', async (req, res) => {
  try {
    validateApiKey();

    const {
      q,
      lang = 'en',
      country,
      max = 10,
      page = 1,
      from,
      to,
      in: searchIn = 'title,description',
      sortby = 'publishedAt',
    } = req.query;

    if (!q || q.trim().length === 0) {
      return res.status(400).json({ error: 'Query parameter "q" is required.' });
    }

    const params = {
      q: q.trim(),
      lang,
      max: Math.min(parseInt(max), 10),
      page: parseInt(page),
      in: searchIn,
      sortby,
      apikey: GNEWS_API_KEY,
    };

    if (country) params.country = country;
    if (from) params.from = from;
    if (to) params.to = to;

    const response = await axios.get(`${GNEWS_BASE_URL}/search`, { params });
    const { totalArticles, articles } = response.data;

    res.json({
      success: true,
      totalArticles,
      articles: articles.map(normalizeArticle),
      query: q,
      page: parseInt(page),
    });
  } catch (error) {
    handleError(error, res);
  }
});

/**
 * GET /api/categories
 * Returns available categories list
 */
app.get('/api/categories', (req, res) => {
  res.json({
    success: true,
    categories: VALID_CATEGORIES.map((cat) => ({
      id: cat,
      label: cat.charAt(0).toUpperCase() + cat.slice(1),
    })),
  });
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function normalizeArticle(article) {
  return {
    title: article.title || '',
    description: article.description || '',
    content: article.content || '',
    url: article.url || '',
    image: article.image || null,
    publishedAt: article.publishedAt || null,
    source: {
      name: article.source?.name || 'Unknown',
      url: article.source?.url || '',
    },
  };
}

function handleError(error, res) {
  console.error('API Error:', error.message);

  if (error.message.includes('GNEWS_API_KEY')) {
    return res.status(500).json({ error: error.message });
  }

  if (error.response) {
    const status = error.response.status;
    const data = error.response.data;

    if (status === 401) {
      return res.status(401).json({ error: 'Invalid API key. Check your GNews API key.' });
    }
    if (status === 403) {
      return res.status(403).json({ error: 'Daily request limit reached. Try again tomorrow.' });
    }
    if (status === 429) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please slow down.' });
    }

    return res.status(status).json({ error: data?.errors?.join(', ') || 'GNews API error.' });
  }

  res.status(500).json({ error: 'Internal server error. Please try again.' });
}

// ─── 404 Handler ─────────────────────────────────────────────────────────────
app.use('*', (req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// ─── Start Server ────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 GNews Backend running on http://localhost:${PORT}`);
  console.log(`📰 API Key configured: ${!!(GNEWS_API_KEY && GNEWS_API_KEY !== 'YOUR_GNEWS_API_KEY_HERE')}`);
  console.log('\nAvailable endpoints:');
  console.log(`  GET /api/health`);
  console.log(`  GET /api/categories`);
  console.log(`  GET /api/top-headlines?category=general&lang=en&max=10`);
  console.log(`  GET /api/search?q=technology&lang=en&max=10\n`);
});

module.exports = app;
