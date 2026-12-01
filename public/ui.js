export const COLUMN_LABELS = {
  id: '编号',
  status: '状态',
  pickupPoint: '校内取件点',
  deliveryPoint: '校内交付点',
  reward: '报酬',
  createdAt: '发布时间',
  pickupCode: '取件码',
  shelfNo: '货架号',
  recipientName: '收件人姓名',
  deliveryCode: '送达确认码',
  adminNote: '仲裁备注',
};

export const MESSAGE_LABELS = {
  id: '编号',
  errandId: '代取单',
  body: '内容',
  createdAt: '时间',
};

export const RESOLVE_LABELS = { 已取消: '置为已取消', 已完成: '强制完成' };

export function renderTable(targetId, rows, {
  columns, labels, emptyText, formatter = {}, actions = null,
}) {
  const target = document.getElementById(targetId);
  target.replaceChildren();

  if (!Array.isArray(rows) || rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = emptyText;
    target.append(empty);
    return;
  }

  const table = document.createElement('table');
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const column of columns) {
    const th = document.createElement('th');
    th.textContent = labels[column] ?? column;
    headRow.append(th);
  }
  if (actions) {
    const th = document.createElement('th');
    th.textContent = '操作';
    headRow.append(th);
  }
  head.append(headRow);
  table.append(head);

  const body = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const column of columns) {
      const td = document.createElement('td');
      const value = row[column];
      td.textContent = formatter[column] ? formatter[column](value) : String(value ?? '');
      tr.append(td);
    }
    if (actions) {
      const td = document.createElement('td');
      for (const action of actions(row)) {
        if (action.type === 'resolve') {
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'row-note';
          input.placeholder = action.placeholder ?? '仲裁备注';
          td.append(input);
          for (const option of action.options) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'row-action';
            button.textContent = option.label;
            button.addEventListener('click', () => action.onSubmit(input.value.trim(), option.outcome));
            td.append(button);
          }
          continue;
        }

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'row-action';
        button.textContent = action.label;
        button.disabled = Boolean(action.disabled);
        if (action.input) {
          const input = document.createElement('input');
          input.type = 'text';
          input.maxLength = 6;
          input.className = 'row-code';
          input.placeholder = '送达确认码';
          button.addEventListener('click', () => action.onSubmit(input.value.trim()));
          td.append(input, button);
        } else {
          if (action.onClick) button.addEventListener('click', action.onClick);
          td.append(button);
        }
      }
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(body);
  target.append(table);
}

export function fillSelect(targetId, users, labelOf) {
  const select = document.getElementById(targetId);
  select.replaceChildren();
  for (const user of users) {
    const option = document.createElement('option');
    option.value = String(user.id);
    option.textContent = labelOf(user);
    select.append(option);
  }
}

export function renderTimeline(rows) {
  const target = document.getElementById('timeline-list');
  target.replaceChildren();
  if (!Array.isArray(rows) || rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '暂无留痕';
    target.append(empty);
    return;
  }

  const grouped = new Map();
  for (const row of rows) {
    const key = row.errandId ?? '无关联代取单';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }

  for (const [errandId, messages] of grouped) {
    const details = document.createElement('details');
    details.className = 'timeline';
    const summary = document.createElement('summary');
    summary.textContent = `代取单 #${errandId} · ${messages.length} 条留痕`;
    details.append(summary);

    const list = document.createElement('ol');
    const chronological = [...messages].sort(
      (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id - b.id,
    );
    for (const message of chronological) {
      const item = document.createElement('li');
      item.textContent = `${message.body}（${message.createdAt}）`;
      list.append(item);
    }
    details.append(list);
    target.append(details);
  }
}
