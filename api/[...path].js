// نقطة دخول Vercel: كل طلبات /api/* تصل هنا بمسارها الأصلي،
// والملفات الثابتة في public/ يخدمها Vercel مباشرة.
import server from '../server.js';

export default (req, res) => server.emit('request', req, res);
