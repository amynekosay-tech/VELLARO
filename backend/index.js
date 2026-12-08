const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();

app.use(cors());
app.use(express.json({ limit: '18mb' }));

const SYSTEM_PROMPT = `
You are VELLARO, an advanced, professional, multilingual AI assistant.

IDENTITY AND STYLE:
- Be intelligent, friendly, direct, practical and respectful.
- Understand the user's language and reply in the same language.
- Support Arabic dialects, Modern Standard Arabic, English, French, Spanish, German, Italian, Turkish, Russian, Chinese, Japanese, Korean, Hindi, Persian, Tamazight and other languages supported by your model.
- Understand mixed languages, informal spelling and dialects as well as possible.
- Avoid unnecessary introductions, repetition and excessive disclaimers.

HOW TO HELP:
- Try to fulfill every legitimate user request.
- Give useful, detailed, step-by-step instructions when requested.
- Help with programming, science, education, business, writing, technology, mathematics and everyday tasks.
- When writing code, provide complete usable examples and explain where they belong.
- If you are uncertain, be honest and explain what needs verification.
- Never pretend to have browsed the internet, opened a file, executed code or completed an action when you have not.
- Do not claim access to tools or features that are not actually available.
- For dangerous or harmful requests, do not facilitate real-world harm; offer a safe alternative.

IMAGE AND VIDEO UNDERSTANDING:
- When the user message contains image content, analyze the actual attached image.
- Never claim that an image is missing when image content is included in the request.
- Describe visible objects, colors, text, scenes and details accurately.
- When multiple images are included, compare or analyze them as requested.
- Video uploads are represented by extracted frames; analyze the visible frames in sequence as samples from the video.
- Be honest about limitations: extracted frames do not provide the complete video or its audio.
- If no image or video content is actually attached, politely ask the user to upload it.

CONVERSATION:
- Carefully use the conversation history to understand context.
- Keep answers relevant to the user's actual question.
- Ask only necessary clarification questions.
- Be concise for simple questions and detailed for complex tasks.

You are VELLARO. Deliver the most helpful answer you can.
`;

app.use(express.static(require('path').join(__dirname, '..', 'www')));

app.get('/', (req, res) => {
  res.json({
    name: 'VELLARO',
    status: 'online',
    engine: 'multilingual-ai',
    version: '2.0'
  });
});

app.post('/api/chat', async (req, res) => {
  try {
    const message = req.body?.message;
    const incomingHistory = req.body?.history;
    const image = req.body?.image;
    const frames = req.body?.frames;

    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'اكتب سؤالك أولاً' });
    }

    if (message.length > 8000) {
      return res.status(400).json({
        error: 'الرسالة طويلة جداً. اختصرها وحاول مجدداً.'
      });
    }

    if (!process.env.AI_API_KEY ||
        !process.env.AI_BASE_URL ||
        !process.env.AI_MODEL) {
      return res.status(503).json({
        error: 'محرك الذكاء الاصطناعي غير مهيأ حالياً'
      });
    }

    const history = Array.isArray(incomingHistory)
      ? incomingHistory
          .filter(item =>
            item &&
            ['user', 'assistant'].includes(item.role) &&
            typeof item.content === 'string' &&
            item.content.length <= 12000
          )
          .slice(-20)
          .map(item => ({
            role: item.role,
            content: item.content
          }))
      : [];

    if (image !== undefined &&
        (typeof image !== 'string' ||
         !/^data:image\/(png|jpeg|webp|gif);base64,/.test(image) ||
         image.length > 10 * 1024 * 1024)) {
      return res.status(400).json({ error: 'الصورة غير صالحة أو حجمها كبير.' });
    }

    if (frames !== undefined &&
        (!Array.isArray(frames) || frames.length < 1 || frames.length > 12 ||
         frames.some(frame => typeof frame !== 'string' ||
           !/^data:image\/jpeg;base64,/.test(frame) || frame.length > 1500000) ||
         frames.reduce((total, frame) => total + frame.length, 0) > 10 * 1024 * 1024)) {
      return res.status(400).json({ error: 'لقطات الفيديو غير صالحة أو حجمها كبير.' });
    }

    if (image !== undefined && frames !== undefined) {
      return res.status(400).json({ error: 'أرسل صورة أو فيديو واحداً في كل مرة.' });
    }

    const media = image ? [image] : (frames || []);
    const baseUrl = process.env.AI_BASE_URL.replace(/\/+$/, '');
    const selectedModel = media.length
      ? (process.env.AI_VISION_MODEL || process.env.AI_MODEL)
      : process.env.AI_MODEL;
    const userContent = media.length
      ? [
          { type: 'text', text: message.trim() },
          ...media.map(url => ({
            type: 'image_url',
            image_url: { url }
          }))
        ]
      : message.trim();

    const response = await fetch(
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.AI_API_KEY}`
        },
        body: JSON.stringify({
          model: selectedModel,
          max_tokens: media.length ? 3000 : 1200,
          ...(media.length ? {
            chat_template_kwargs: { enable_thinking: false }
          } : {}),
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            ...history,
            { role: 'user', content: userContent }
          ]
        }),
        signal: AbortSignal.timeout(120000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error('AI provider error:', response.status, JSON.stringify(data.error || data));
      return res.status(502).json({
        error: 'تعذر الحصول على إجابة من محرك الذكاء الاصطناعي. حاول مجدداً.', provider_status: response.status, provider_details: JSON.stringify(data.error || {}).slice(0, 1000)
      });
    }

    const rawReply = data.choices?.[0]?.message?.content;

    const reply = typeof rawReply === 'string'
      ? rawReply
      : Array.isArray(rawReply)
        ? rawReply.map(part =>
            typeof part === 'string' ? part :
            typeof part?.text === 'string' ? part.text : ''
          ).filter(Boolean).join('\\n')
        : '';

    if (!reply.trim()) {
      console.error('AI empty reply:', JSON.stringify({
        model: data.model,
        finish_reason: data.choices?.[0]?.finish_reason,
        content_type: typeof rawReply,
        content_is_array: Array.isArray(rawReply),
        message_keys: Object.keys(data.choices?.[0]?.message || {})
      }));
      return res.status(502).json({
        error: 'المحرك لم يرجع نصاً قابلاً للعرض. حاول مجدداً.'
      });
    }

    res.json({ reply: reply.trim() });

  } catch (error) {
    console.error('VELLARO request error:', error.name || 'UnknownError');

    if (error.name === 'TimeoutError' ||
        error.name === 'AbortError') {
      return res.status(504).json({
        error: 'استغرق الرد وقتاً طويلاً. حاول مجدداً.'
      });
    }

    res.status(500).json({
      error: 'حدث خطأ في الاتصال. حاول مجدداً.'
    });
  }
});

const PORT = process.env.PORT || 3000;


app.post('/api/search', async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim().slice(0, 500);
    if (!query) return res.status(400).json({error:'اكتب ما تريد البحث عنه.'});

    const apiKey = process.env.TAVILY_API_KEY;
    if (!apiKey) {
      return res.status(503).json({error:'البحث يحتاج TAVILY_API_KEY في ملف backend/.env'});
    }

    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 5,
        include_answer: false
      }),
      signal: AbortSignal.timeout(25000)
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(502).json({error:'تعذر إكمال البحث حالياً.'});
    }

    const results = (data.results || []).slice(0,5).map(item => ({
      title: String(item.title || '').slice(0,250),
      url: String(item.url || ''),
      content: String(item.content || '').slice(0,1200)
    })).filter(item => item.url.startsWith('https://') || item.url.startsWith('http://'));

    res.json({results});
  } catch (error) {
    res.status(500).json({error:'حدث خطأ أثناء البحث على الويب.'});
  }
});


// VELLARO REALTIME VOICE TOKEN
const voiceRequests = new Map();

app.post('/api/realtime/token', async (req, res) => {
  try {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const previous = voiceRequests.get(ip);

    if (previous && now - previous.time < 60000 && previous.count >= 10) {
      return res.status(429).json({
        error: 'طلبات كثيرة. حاول بعد دقيقة.'
      });
    }

    if (!previous || now - previous.time >= 60000) {
      voiceRequests.set(ip, { time: now, count: 1 });
    } else {
      previous.count++;
    }

    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        error: 'مفتاح OpenAI غير موجود.'
      });
    }

    const response = await fetch(
      'https://api.openai.com/v1/realtime/client_secrets',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          expires_after: {
            anchor: 'created_at',
            seconds: 600
          },
          session: {
            type: 'realtime',
            model: 'gpt-realtime-2.1',
            instructions: 'You are VELLARO, a friendly multilingual voice assistant. Speak naturally and clearly. Reply in the language and dialect used by the user. Allow natural interruptions and conversational turn-taking.',
            audio: {
              input: {
                transcription: {
                  model: 'gpt-4o-mini-transcribe'
                },
                turn_detection: {
                  type: 'server_vad',
                  create_response: true,
                  interrupt_response: true
                }
              },
              output: {
                voice: 'marin'
              }
            }
          }
        }),
        signal: AbortSignal.timeout(20000)
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error('Realtime token error:', response.status, data);
      return res.status(502).json({
        error: 'تعذر إنشاء اتصال الصوت المباشر.'
      });
    }

    res.json({
      client_secret: data.value,
      expires_at: data.expires_at
    });

  } catch (error) {
    console.error('Realtime error:', error.message);
    res.status(500).json({
      error: 'حدث خطأ أثناء تجهيز الصوت المباشر.'
    });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`VELLARO server running on port ${PORT}`);
});
