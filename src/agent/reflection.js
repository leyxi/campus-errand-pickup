/**
 * 意图反思引擎（离线可用，零 API Key）。
 *
 * 与旧的「单个关键词命中即返回」不同，这里模拟一次反思：
 *   1. 归一化用户表达（口语、标点、语气词）
 *   2. 对每个意图用多条语义线索加权打分，取最高且超过阈值的意图
 *   3. 识别疑问语气，防止「我发布的代取单有哪些」被当成发布操作
 *   4. 遇到「它 / 刚才那个 / 继续」等指代，结合上下文复用上一轮意图
 *   5. 分数不足或意图相近时，给出澄清式回答，而不是硬猜
 *
 * 本模块只做「理解」，不访问数据库；MCP 工具调用仍由 Agent 完成。
 */

const QUERY_TONE = /哪些|哪些|多少|什么|有没有|吗|呢|几|[？?]|列表|记录|状态|详情|查|看看|情况|怎么|如何/;
const PUBLISH_VERB = /发布|发单|发一?个?单|下单|挂单/;
const CLAIM_VERB = /抢|接单|接一?个?单|拿下|接活/;
const GREETING = /^(你好|您好|hi|hello|在吗|嗨|喂)|帮助|能做什么|怎么用|你会什么|功能/;
const REFERENCE = /^(它|他|她|这个|那个|刚才|上面|继续|还有呢|再查|同样|一样|那么|此外)/;

/** 每个意图带多条线索：高区分度词权重高，通用词权重低。 */
const INTENT_CLUES = [
  {
    name: 'list_wallet_entries', label: '钱包流水',
    clues: [
      { re: /流水|明细|账目|账单|收支|每一笔/, w: 5 },
      { re: /钱包.*(记录|历史|变动)|(记录|历史|变动).*钱包/, w: 5 },
      { re: /钱.*(花|去).*(哪|什么)|钱.*怎么没/, w: 4 },
      { re: /冻结.*(记录|情况)|划转.*记录/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'get_wallet', label: '钱包余额',
    clues: [
      { re: /钱包|余额|冻结|资金|存款|结余|账户.*钱|钱.*够/, w: 4 },
      { re: /多少钱|还剩多少|还有多少|多少余额|有几块|富余|剩多少/, w: 4 },
      { re: /穷|没钱|缺钱|钱够不够|还能花多少/, w: 3 },
    ],
    exclude: [/流水|明细|账目|账单/],
  },
  {
    name: 'list_hall', label: '待接单大厅',
    clues: [
      { re: /待接单|大厅|空单|可以抢|能抢|抢单大厅/, w: 5 },
      { re: /有什么单|有哪些单|有单.*(吗|呢)|什么活|啥活|什么单|啥单/, w: 4 },
      { re: /现在.*(单|活)|目前.*(单|活)|有没有.*接/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'list_mine', label: '我发布的代取单',
    clues: [
      { re: /我发布|我发的|我发起|我下的单|我挂的|我委托/, w: 5 },
      { re: /我的代取单|我的单|发单列表|我发过的/, w: 4 },
      { re: /我的.*(任务|委托|订单)/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'list_assigned', label: '我接到的代取单',
    clues: [
      { re: /我接的|我抢的|我接到的|我抢到的|我的接单/, w: 5 },
      { re: /接到.*单|抢到.*单|手上的单|我在(送|跑)的单/, w: 4 },
      { re: /我的.*(接单|任务)/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'list_messages', label: '站内消息',
    clues: [
      { re: /消息|通知|留痕|状态变化/, w: 5 },
      { re: /谁.*(给我|发).*消息|新消息|未读|有人.*通知/, w: 4 },
      { re: /系统.*(提示|消息)|收到的信息/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'list_reviews', label: '评价',
    clues: [
      { re: /评价|评分|待我评价/, w: 5 },
      { re: /我要评价|评价.*(谁|哪些)|待评价|评价记录/, w: 4 },
      { re: /打.*星|给.*评价/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'list_topups', label: '充值申请',
    clues: [
      { re: /充值申请|充值记录|我的充值|审批/, w: 5 },
      { re: /充.*(到|成功|进度|状态)|充值.*(通过|拒绝|结果)/, w: 4 },
      { re: /我充的钱|申请.*充值/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'list_users', label: '用户名单',
    clues: [
      { re: /用户|名单|账号|成员/, w: 4 },
      { re: /多少人|有哪些人|都有谁|注册.*(人|账号)/, w: 5 },
      { re: /系统.*(人|用户)|一共.*人/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'list_disputes', label: '纠纷仲裁',
    clues: [
      { re: /纠纷|仲裁|争议/, w: 5 },
      { re: /待处理.*纠纷|需要.*仲裁|有.*争议/, w: 4 },
    ],
    exclude: [],
  },
  {
    name: 'system_overview', label: '系统概览',
    clues: [
      { re: /概览|统计|汇总|系统情况|整体情况|运营情况|规模/, w: 5 },
      { re: /总共.*单|一共.*单|多少.*单|几单|多少.*代取/, w: 4 },
      { re: /系统.*(怎么样|如何|跑得|运行)|平台.*情况|全部.*单|整体.*单/, w: 4 },
    ],
    exclude: [],
  },
  {
    name: 'publish_errand', label: '发布代取单',
    clues: [
      { re: PUBLISH_VERB, w: 4 },
      { re: /取件点|交付点|取件码|货架号|收件人|报酬/, w: 2 },
    ],
    exclude: [],
  },
  {
    name: 'claim_errand', label: '抢单',
    clues: [
      { re: CLAIM_VERB, w: 4 },
      { re: /#[0-9]+|第?[0-9]+号单/, w: 3 },
    ],
    exclude: [],
  },
  {
    name: 'request_topup', label: '充值申请',
    clues: [
      { re: /充值\s*\d|充\s*\d+(?:块|元)/, w: 5 },
      { re: /我要充|帮我充|申请充值/, w: 4 },
    ],
    exclude: [],
  },
  {
    name: 'greeting', label: '问候与能力咨询',
    clues: [
      { re: GREETING, w: 5 },
    ],
    exclude: [],
  },
];

const THRESHOLD = 4;

/** 归一化：统一标点、去语气词与空白，英文转小写。 */
export function normalize(text) {
  return String(text ?? '')
    .replace(/[，。！？、；：""''（）《》\s,.!?;:'"()]/g, '')
    .replace(/^(请问|那个|嗯|额|那个那个)/, '')
    .replace(/(啊|呀|嘛|哦|呢|吧)$/, '')
    .toLowerCase();
}

function scoreIntent(intent, normalized, original) {
  let score = 0;
  const matched = [];
  for (const clue of intent.clues) {
    if (clue.re.test(normalized) || clue.re.test(original)) {
      score += clue.w;
      matched.push(clue.w);
    }
  }
  for (const pattern of intent.exclude) {
    if (pattern.test(normalized) || pattern.test(original)) {
      score -= 3;
    }
  }
  return { score, matched };
}

/**
 * 反思用户真实意图。
 * @returns {{ intent: string|null, confidence: number, candidates: Array, thought: string,
 *             queryTone: boolean, reference: boolean, fromHistory: boolean }}
 */
export function understand(message, history = []) {
  const original = String(message ?? '');
  const normalized = normalize(original);
  if (!normalized) {
    return {
      intent: null, confidence: 0, candidates: [], queryTone: false,
      reference: false, fromHistory: false,
      thought: '用户没有输入有效内容。',
    };
  }

  const queryTone = QUERY_TONE.test(original);
  const reference = REFERENCE.test(original) && normalized.length <= 8;

  const ranked = INTENT_CLUES
    .map((intent) => ({ name: intent.name, label: intent.label, ...scoreIntent(intent, normalized, original) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  // 疑问语气下，发布/抢单等操作意图不得压过查询意图。
  if (queryTone && (PUBLISH_VERB.test(original) || CLAIM_VERB.test(original))) {
    const op = ranked.find((item) => item.name === 'publish_errand' || item.name === 'claim_errand');
    if (op) op.score = Math.max(0, op.score - 4);
    ranked.sort((a, b) => b.score - a.score);
  }

  // 指代消解：结合上一轮用户提问复用意图。
  if (reference && history.length) {
    const previous = [...history].reverse().find((turn) => turn.role === 'user');
    if (previous) {
      const prior = understand(previous.content, []);
      if (prior.intent && prior.confidence >= THRESHOLD) {
        return {
          intent: prior.intent,
          confidence: Math.max(prior.confidence - 1, THRESHOLD),
          candidates: [{ name: prior.intent, label: prior.label, score: prior.confidence }],
          thought: `用户说「${original}」是在指代上一轮的问题，反思后沿用「${prior.label}」意图继续处理。`,
          queryTone: true, reference: true, fromHistory: true,
        };
      }
    }
  }

  const top = ranked[0];
  if (!top || top.score < THRESHOLD) {
    const near = ranked.slice(0, 3);
    // 完全无关的问题（如天气、闲聊）当作能力边界问题，给出友好引导而非机械罗列。
    const unrelated = !near.length;
    const thought = unrelated
      ? '用户的问题超出本系统的能力范围，坦诚说明边界并引导到能帮忙的事项。'
      : near.length
        ? `用户表达比较模糊（最高线索分 ${top?.score ?? 0}），不足以确定意图，需要澄清而不是猜测。`
        : '没有匹配到任何已知能力的线索，需要澄清。';
    return {
      intent: unrelated ? 'unrelated' : null,
      confidence: top?.score ?? 0, candidates: near,
      thought, queryTone, reference, fromHistory: false,
    };
  }

  // 两个意图分数接近时视为歧义（例如「我的单」可能指发布也可能指接单）。
  const second = ranked[1];
  const ambiguous = second && second.score >= top.score - 1 && second.name !== top.name;
  const toolText = top.name === 'greeting'
    ? '直接介绍自己，不调用工具。'
    : `据此选择 MCP 工具获取真实数据后再回答。`;
  return {
    intent: top.name,
    confidence: top.score,
    candidates: ranked.slice(0, 3),
    thought: ambiguous
      ? `用户问题可能同时涉及「${top.label}」与「${second.label}」，先按线索更强的「${top.label}」处理。`
      : `反思用户表达后，判断想问的是「${top.label}」（线索分 ${top.score}），${toolText}`,
    queryTone, reference, fromHistory: false,
  };
}

/** 低置信或歧义时的澄清回答，列出候选让用户选择。 */
export function clarifyAnswer(understanding) {
  const candidates = understanding.candidates ?? [];
  if (!candidates.length) {
    return '这个问题我暂时没有对应的工具。我可以帮你查询代取单、钱包余额与流水、站内消息、评价、充值申请、用户名单，或发布代取单、抢单、提交充值申请。你可以换个说法试试。';
  }
  const options = candidates.map((item) => `「${item.label}」`).join('、');
  return `我不太确定你想问的是 ${options} 中的哪一项。可以直接说得更具体些，例如「看看待接单大厅有什么单」「我的钱包还有多少钱」「我接到了哪些单」。`;
}

const EMPTY_HINTS = {
  list_wallet_entries: '目前还没有钱包流水，发单冻结、完成划转或充值入账后这里就会有记录。',
  get_wallet: '没有查询到钱包信息。',
  list_hall: '待接单大厅现在没有代取单。你可以让我帮你发布一条，或稍后再来看。',
  list_mine: '你还没有发布过代取单。想发一单的话，告诉我取件点、交付点、取件码、货架号、收件人和报酬即可。',
  list_assigned: '你目前没有接到的代取单，可以去待接单大厅看看有没有合适的单。',
  list_messages: '目前没有站内消息。代取单状态变化时会在这里留下记录。',
  list_reviews: '目前没有需要处理的评价。',
  list_topups: '没有充值申请记录。需要的话可以说「充值 50」。',
  list_users: '没有查询到用户名单。',
  list_disputes: '目前没有待仲裁的纠纷。',
  system_overview: '暂未查询到系统概览数据。',
};

/**
 * 结果反思：检查工具结果是否真的回答了用户问题。
 * @returns {{ note: string, empty: boolean, suggestion: string|null }}
 */
export function reflectResults(message, calls, results) {
  const failed = results.filter((item) => !item.ok);
  if (failed.length) {
    const names = failed.map((item) => item.name).join('、');
    return {
      note: `反思：${names} 执行失败，未能取得数据，我会如实说明原因而不是编造结果。`,
      empty: true,
      suggestion: null,
    };
  }
  if (!results.length) {
    return { note: '反思：本次没有调用工具，答案基于用户对能力的询问。', empty: false, suggestion: null };
  }
  const empty = results.every((item) => {
    const data = item.data;
    if (Array.isArray(data)) return data.length === 0;
    if (data && typeof data === 'object') {
      if (Array.isArray(data.pending) && Array.isArray(data.records)) {
        return data.pending.length === 0 && data.records.length === 0;
      }
      return Object.keys(data).length === 0;
    }
    return !data;
  });
  if (empty) {
    const hint = EMPTY_HINTS[results[0].name] ?? '这次没有查询到数据。';
    return {
      note: '反思：工具已执行但返回为空，我会明确告诉用户「没有数据」并给出下一步建议，而不是含糊其辞。',
      empty: true,
      suggestion: hint,
    };
  }
  return {
    note: '反思：工具返回了真实数据，可以据此回答用户的问题。',
    empty: false,
    suggestion: null,
  };
}
