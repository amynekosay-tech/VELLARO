const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/', (req, res) => {
  res.json({
    name: 'VELLARO',
    status: 'online',
    engine: 'ready-to-connect'
  });
});

app.post('/api/chat', async (req, res) => {
  try {
    const { message, history = [] } = req.body;

    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'اكتب سؤالك أولاً' });
    }

    if (!process.env.AI_API_KEY ||
        !process.env.AI_BASE_URL ||
        !process.env.AI_MODEL) {
      return res.status(503).json({
        error: 'AI engine is not configured yet'
      });
    }

    const response = await fetch(
      `${process.env.AI_BASE_URL}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.AI_API_KEY}`
        },
        body: JSON.stringify({
          model: process.env.AI_MODEL,
          messages: [
            {
              role: 'system',
              content: 'You are VELLARO, a helpful multilingual AI assistant. Answer clearly and accurately.'
            },
            ...history,
            { role: 'user', content: message }
          ]
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data.error?.message || 'AI provider error'
      });
    }

    res.json({
      reply: data.choices?.[0]?.message?.content || ''
    });

  } catch (error) {
    res.status(500).json({ error: 'Server connection error' });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`VELLARO server running on port ${PORT}`);
});
