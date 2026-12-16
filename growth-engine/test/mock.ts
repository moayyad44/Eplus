import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Local stand-ins for Meta's Graph API, Claude's Messages API and ElevenLabs, so the engine can be tested end to end
 * without any account, key or cost. They record what the engine sent.
 */
export interface Recorded { path: string; body: any; headers: http.IncomingHttpHeaders } // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Mock {
  url: string;
  sends: Recorded[];
  ai: Recorded[];
  stt: number;
  failAi: boolean;
  close(): Promise<void>;
}

const text = (t: string, usage = { input_tokens: 1200, output_tokens: 80, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0 }) =>
  ({ id: `msg_${Math.random()}`, type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage });

const toolUse = (name: string, input: object) =>
  ({ id: `msg_${Math.random()}`, type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: `tu_${Math.random()}`, name, input }], stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 3000 } });

/** Scripted "model": reacts to keywords in the last customer message, the way the real one would use the tools. */
function brain(body: any): object { // eslint-disable-line @typescript-eslint/no-explicit-any
  const msgs = body.messages as { role: string; content: any }[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  const last = msgs[msgs.length - 1];
  const lastBlocks = Array.isArray(last.content) ? last.content : [{ type: 'text', text: last.content }];
  if (lastBlocks.some((b: { type: string }) => b.type === 'tool_result')) {
    const r = lastBlocks.find((b: { type: string }) => b.type === 'tool_result').content as string;
    if (r.startsWith('تم التحويل')) return text('أكيد، زميلي من العيادة رح يكمل معك هلّق.');
    if (r.startsWith('تم تسجيل طلب الحجز')) return text('تمام، سجلت طلبك وموظف العيادة رح يتواصل معك ليأكد الموعد.');
    if (r.startsWith('تم التسجيل')) return text('سؤال مهم، خليني أتأكد وأرجعلك.');
    return text('تمام.');
  }
  const userText = lastBlocks.filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join(' ');
  const sys = (body.system as { text: string }[]).map((b) => b.text).join('\n');
  const serviceId = /\[id: ([0-9a-f-]{36})\]/.exec(sys)?.[1] ?? 'none';
  if (userText.includes('احجز')) return toolUse('request_booking', { full_name: 'أبو خالد', service_id: serviceId, preferred_time: 'الخميس الساعة 5', phone: '0791230000' });
  if (userText.includes('موظف')) return toolUse('handoff_to_human', { reason: 'طلب موظف' });
  if (userText.includes('تأمين')) return toolUse('log_unanswered_question', { question: 'هل تقبلون تأمين النقابة؟' });
  if (userText.includes('اسمي')) return toolUse('save_lead_info', { full_name: 'سامي', service_id: serviceId, interest: 4 });
  return text('أهلين! كيف بقدر أساعدك؟ بتحب تعرف عن العلاج الطبيعي؟');
}

export async function startMock(): Promise<Mock> {
  let seq = 0; // Meta's ids never repeat, even when a test clears the recorded sends
  const state = { sends: [] as Recorded[], ai: [] as Recorded[], stt: 0, failAi: false };
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const path = (req.url ?? '').split('?')[0];
      const send = (status: number, data: unknown, type = 'application/json') => {
        res.writeHead(status, { 'content-type': type });
        res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
      };
      if (path === '/v1/messages') {
        const body = JSON.parse(raw.toString());
        state.ai.push({ path, body, headers: req.headers });
        if (state.failAi) return send(500, { type: 'error', error: { type: 'api_error', message: 'boom' } });
        return send(200, brain(body));
      }
      if (path === '/v1/speech-to-text') {
        state.stt++;
        return send(200, { text: 'بدي أحجز موعد علاج طبيعي' });
      }
      if (/\/messages$/.test(path) && req.method === 'POST') {
        const body = JSON.parse(raw.toString());
        state.sends.push({ path, body, headers: req.headers });
        if (body.to === '962700000000') return send(400, { error: { message: 'Recipient not allowed', code: 131030 } });
        return path.includes('/me/') ? send(200, { recipient_id: body.recipient.id, message_id: `m_${state.sends.length}` }) : send(200, { messages: [{ id: `wamid.out${++seq}` }] });
      }
      if (path.endsWith('/media-1')) return send(200, { url: `http://${req.headers.host}/download/media-1`, mime_type: 'audio/ogg' });
      if (path === '/download/media-1') return send(200, Buffer.from('OggS-fake'), 'audio/ogg');
      send(404, { error: { message: 'not found' } });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return Object.assign(state, { url, close: () => new Promise<void>((r) => server.close(() => r())) }) as Mock;
}
