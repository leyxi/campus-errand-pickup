/**
 * 离线意图规划器：不依赖外部大模型，通过 reflection.js 的语义反思引擎把自然语言
 * 映射成 MCP 工具调用。多线索加权打分替代了旧的「首位关键词命中」，能理解同义、
 * 口语与追问表达，并在不确定时澄清而不是硬猜。
 * 真实大模型接入见 llm.js 的 openai 模式，两者共用同一套 Agent 事件协议。
 */
import { understand, clarifyAnswer, reflectResults } from './reflection.js';

const GREETING_ANSWER = '你好，我是校园跑腿代取系统的 AI 助手。我可以查询待接单大厅、我的代取单、钱包余额与流水、站内消息、评价、充值申请与用户名单，也能帮你发布代取单、抢单和提交充值申请。所有操作都通过 MCP 工具完成，数据来自当前登录身份。试着问我「我的钱包还有多少钱」或「待接单大厅有什么单」。';

function parsePublish(message) {
  if (!/发布|发一?个?单|发单/.test(message)) return null;
  // 查询类问句不算发布意图，例如「我发布的代取单有哪些？」。
  // 若句子带疑问/列举语气，且没有给出任何带字段标记的发布要素，就交给查询规则处理。
  const hasPublishFields = /(?:取件点|交付点|送达点|取件码|货架号|收件人|姓名|报酬|酬金)\s*[:：为]\s*\S/.test(message);
  const isQueryTone = /[？?]/.test(message) || /哪些|多少|有什么|有哪些|列表|记录|状态|详情/.test(message);
  if (isQueryTone && !hasPublishFields) return null;
  const pick = (label, pattern) => {
    const match = message.match(pattern);
    return match ? match[1].trim() : null;
  };
  const value = {
    pickupPoint: pick('取件点', /(?:取件点|校内取件点)[:：为]?\s*([^\s，,。；;]+)/),
    deliveryPoint: pick('交付点', /(?:交付点|送达点)[:：为]?\s*([^\s，,。；;]+)/),
    pickupCode: pick('取件码', /(?:取件码)[:：为]?\s*([^\s，,。；;]+)/),
    shelfNo: pick('货架号', /(?:货架号)[:：为]?\s*([^\s，,。；;]+)/),
    recipientName: pick('收件人', /(?:收件人|姓名)[:：为]?\s*([^\s，,。；;]+)/),
    reward: Number(pick('报酬', /(?:报酬|酬金)[:：为]?\s*(\d+(?:\.\d+)?)/)),
  };
  const labels = {
    pickupPoint: '取件点', deliveryPoint: '交付点', pickupCode: '取件码',
    shelfNo: '货架号', recipientName: '收件人', reward: '报酬',
  };
  const missing = Object.entries(value)
    .filter(([, v]) => v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v)))
    .map(([key]) => labels[key]);
  if (missing.length) {
    return {
      thought: '用户想发布代取单，但要素还不齐全，需要补齐后再调用发布工具。',
      calls: [],
      answer: `发布代取单还缺少：${missing.join('、')}。请按「取件点、交付点、取件码、货架号、收件人、报酬」的格式补充，例如：发布代取单，取件点：快递驿站 A，交付点：3 号宿舍楼下，取件码：8-3-2041，货架号：B12-07，收件人：张三，报酬：3。`,
    };
  }
  return {
    thought: '识别到发布代取单意图，且六个要素齐全，准备调用 MCP 发布工具。',
    calls: [{ name: 'publish_errand', arguments: value }],
  };
}

function planClaims(message) {
  const claimMatch = message.match(/抢(?:单)?\s*#?(\d+)/) ?? message.match(/接(?:单)?\s*#?(\d+)/);
  if (claimMatch) {
    return {
      thought: '识别到抢单意图，准备调用 MCP 抢单工具。',
      calls: [{ name: 'claim_errand', arguments: { errandId: Number(claimMatch[1]) } }],
    };
  }
  if (/充值\s*(\d+(?:\.\d+)?)/.test(message) && !/充值申请|充值记录|我的充值/.test(message)) {
    const amount = Number(message.match(/充值\s*(\d+(?:\.\d+)?)/)[1]);
    return {
      thought: '识别到充值申请意图，准备调用 MCP 充值工具。',
      calls: [{ name: 'request_topup', arguments: { amount } }],
    };
  }
  return null;
}

export function planOffline(message, history = []) {
  const text = String(message ?? '').trim();
  if (!text) {
    return { thought: '用户没有输入内容。', calls: [], answer: '请输入你想查询或操作的内容。' };
  }

  const insight = understand(text, history);
  const thought = insight.thought;

  // 发布/抢单/充值这类带参数的写操作，仍走专用解析器提取参数；
  // 但只有反思引擎判定为该意图时才启用，避免「我发布的单有哪些」被误判为发布。
  if (insight.intent === 'publish_errand') {
    const publish = parsePublish(text);
    if (publish) return { ...publish, thought };
  }
  if (insight.intent === 'claim_errand') {
    const claims = planClaims(text);
    if (claims) return { ...claims, thought };
  }
  if (insight.intent === 'request_topup') {
    const claims = planClaims(text);
    if (claims) return { ...claims, thought };
  }

  if (insight.intent === 'greeting') {
    return { thought, calls: [], answer: GREETING_ANSWER };
  }

  if (insight.intent === 'unrelated') {
    return {
      thought,
      calls: [],
      answer: '这个我没法帮你处理——我是校园跑腿代取系统的助手，只熟悉大厅、代取单、钱包、消息、评价、充值和账号这些事。如果你想查单、发单或看钱包，直接说就行。',
    };
  }

  if (insight.intent) {
    return {
      thought,
      calls: [{ name: insight.intent, arguments: {} }],
    };
  }

  return { thought, calls: [], answer: clarifyAnswer(insight) };
}

function money(value) {
  return `¥${Number(value ?? 0).toFixed(2)}`;
}

function summarize(name, data) {
  switch (name) {
    case 'get_wallet':
      return data ? `钱包余额 ${money(data.balance)}，冻结金额 ${money(data.frozen)}。` : '没有查询到钱包信息。';
    case 'list_wallet_entries':
      return data.length
        ? `钱包流水共 ${data.length} 笔，最近三笔：${data.slice(0, 3).map((e) => `${e.kind} ${money(Math.abs(e.amount))}（余额 ${money(e.balanceAfter)}）`).join('；')}。`
        : '目前还没有钱包流水。';
    case 'list_hall':
      return data.length
        ? `待接单大厅现有 ${data.length} 条代取单：${data.slice(0, 5).map((o) => `#${o.id} ${o.pickupPoint}→${o.deliveryPoint}，报酬 ${money(o.reward)}`).join('；')}${data.length > 5 ? ' 等' : ''}。`
        : '待接单大厅暂时没有代取单。';
    case 'list_mine':
      return data.length
        ? `你发布了 ${data.length} 条代取单：${data.slice(0, 5).map((o) => `#${o.id}（${o.status}，报酬 ${money(o.reward)}）`).join('；')}${data.length > 5 ? ' 等' : ''}。`
        : '你还没有发布过代取单。';
    case 'list_assigned':
      return data.length
        ? `你接到了 ${data.length} 条代取单：${data.slice(0, 5).map((o) => `#${o.id}（${o.status}）`).join('；')}${data.length > 5 ? ' 等' : ''}。`
        : '你目前没有接到的代取单。';
    case 'list_messages':
      return data.length
        ? `站内消息共 ${data.length} 条，最近三条：${data.slice(0, 3).map((m) => m.body).join('；')}。`
        : '目前没有站内消息。';
    case 'list_reviews':
      return `待你评价 ${data.pending.length} 条，已有评价记录 ${data.records.length} 条。`;
    case 'list_topups':
      return data.length
        ? `充值申请共 ${data.length} 笔：${data.slice(0, 5).map((t) => `#${t.id} ${money(t.amount)}（${t.status}）`).join('；')}。`
        : '没有充值申请记录。';
    case 'list_users':
      return `系统里有 ${data.length} 个账号：${data.slice(0, 8).map((u) => u.displayName).join('、')}${data.length > 8 ? ' 等' : ''}。`;
    case 'list_disputes':
      return data.length
        ? `待仲裁的纠纷共 ${data.length} 条：${data.slice(0, 5).map((o) => `#${o.id}（${o.status}）`).join('；')}。`
        : '目前没有待仲裁的纠纷。';
    case 'system_overview': {
      const byStatus = data.byStatus.map((row) => `${row.status} ${row.count} 条`).join('，');
      return `系统概览：${byStatus || '暂无代取单'}；校园用户 ${data.campusUserCount} 人；钱包总额 ${money(data.walletTotal)}。`;
    }
    case 'publish_errand':
      return `已发布代取单 #${data.id}，状态 ${data.status}，已冻结报酬 ${money(data.reward)}。`;
    case 'claim_errand':
      return `抢单成功，代取单 #${data.id} 现在是「${data.status}」。`;
    case 'request_topup':
      return `充值申请 #${data.id} 已提交，金额 ${money(data.amount)}，状态 ${data.status}，需管理员审批后入账。`;
    default:
      return '工具已执行完成。';
  }
}

export function composeOfflineAnswer(message, calls, results) {
  const failed = results.filter((item) => !item.ok);
  const parts = [];
  if (failed.length) parts.push(failed.map((item) => `${item.name}：${item.error}`).join('；'));
  const ok = results.filter((item) => item.ok);
  if (ok.length === 1) parts.push(summarize(ok[0].name, ok[0].data));
  else if (ok.length > 1) parts.push(...ok.map((item) => summarize(item.name, item.data)));
  if (!parts.length) return '这次没有查询到可展示的结果。你可以问我代取单、钱包、消息、评价等问题，或换个说法试试。';

  // 结果反思：数据为空时补一句可执行的建议，而不是干巴巴地报"没有"。
  const reflection = reflectResults(message, calls, results);
  if (reflection.empty && reflection.suggestion && ok.length === 1) {
    const base = parts[0];
    parts[0] = `${base} ${reflection.suggestion}`;
  }
  return parts.join('\n');
}
