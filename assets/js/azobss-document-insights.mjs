export function mountInsights({el,source,request,onChange,openDocument}) {
  const panel = el('insights');
  const controller = new AbortController();
  const listen = (node,event,handler) => node.addEventListener(event,handler,{signal:controller.signal});
  const form = el('relation-search');
  const status = el('insights-status');
  const listStatus = el('relation-search-status');
  const endpoint = '/'+source.row.id;
  let alive = true;
  let locked = false;
  let searchVersion = 0;

  function show(node,message) {
    if (alive) node.textContent = message;
  }
  function action(label,handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn gray';
    button.textContent = label;
    listen(button,'click',handler);
    return button;
  }
  function describe(record,aside) {
    const item = document.createElement('li');
    const label = document.createElement('strong');
    label.textContent = record.label;
    item.append(label);
    const text = [aside,record.kind,record.status,record.amount == null ? '' : new Intl.NumberFormat('en-MY',{
      style:'currency',currency:'MYR'
    }).format(record.amount)].filter(Boolean).join(' · ');
    if (text) {
      const note = document.createElement('small');
      note.textContent = text;
      item.append(note);
    }
    return item;
  }
  async function link(actionName,record) {
    if (locked) return;
    locked = true;
    show(status,actionName === 'link' ? 'Linking record…' : 'Removing link…');
    try {
      const result = await request(endpoint+'/related-records',{
        method:'PATCH',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:actionName,type:record.type,targetId:record.id})
      });
      if (!alive) return;
      render(result);
      show(status,actionName === 'link' ? 'Record linked.' : 'Link removed.');
    } catch (error) { show(status,error.message); }
    finally { locked = false; }
  }
  function render(data) {
    if (!alive) return;
    const category = el('suggested-category');
    category.replaceChildren();
    if (data.category) {
      const name = source.folderName(data.category.id);
      const explanation = document.createElement('p');
      const inFolder = source.row.folderId === data.category.id;
      explanation.textContent = (inFolder ? 'Filed under ' : 'Suggested category: ')+name+'. '+data.category.reason;
      category.append(explanation);
      if (!inFolder) {
        category.append(action('Apply category',async () => {
          if (locked) return;
          locked = true;
          try {
            const result = await request(endpoint+'/insights',{method:'PATCH'});
            if (!alive) return;
            onChange(result.document);
            render(data);
            show(status,'Category updated.');
          } catch (error) { show(status,error.message); }
          finally { locked = false; }
        }));
      }
    } else {
      const info = document.createElement('p');
      info.textContent = 'No clear category suggestion.';
      category.append(info);
    }

    const duplicateList = el('duplicate-list');
    duplicateList.replaceChildren(...data.duplicates.map(record => {
      const why = (record.level === 'same-file' ? 'Identical file · ' : 'Possible duplicate · ')+record.reason;
      const item = describe(record,why);
      item.append(action('Open document',() => openDocument(record.document)));
      const linked = data.linked.some(target=>target.type === 'document' && target.id === record.id);
      if (!linked) item.append(action('Link document',() => void link('link',record)));
      return item;
    }));
    show(el('duplicate-status'),data.duplicates.length ? '' : 'No matching duplicates found.');

    el('linked-records').replaceChildren(...data.linked.map(record => {
      const item = describe(record,record.unavailable ? 'Record unavailable' : '');
      if (record.document) item.append(action('Open document',()=>openDocument(record.document)));
      item.append(action('Remove link',()=>void link('unlink',record)));
      return item;
    }));
    show(el('linked-status'),data.linked.length ? '' : 'No linked records.');
    if (data.reference && !form.elements.q.value) form.elements.q.value = data.reference;
  }

  async function load() {
    show(status,'Checking categories and links…');
    try {
      render(await request(endpoint+'/insights'));
      show(status,'');
    } catch (error) { show(status,error.message); }
  }

  listen(form,'submit',async event => {
    event.preventDefault();
    const version = ++searchVersion;
    show(listStatus,'Looking for matching records…');
    el('relation-results').replaceChildren();
    try {
      const data = await request(endpoint+'/related-records',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))
      });
      if (!alive || version !== searchVersion) return;
      el('relation-results').replaceChildren(...data.records.map(record => {
        const item=describe(record,'');
        item.append(action('Link record',()=>void link('link',record)));
        if (record.document) item.append(action('Open document',()=>openDocument(record.document)));
        return item;
      }));
      show(listStatus,data.records.length ? '' : 'No records match this reference.');
    } catch (error) { if (version === searchVersion) show(listStatus,error.message); }
  });

  form.reset();
  el('suggested-category').replaceChildren();
  el('duplicate-list').replaceChildren();
  el('linked-records').replaceChildren();
  el('relation-results').replaceChildren();
  show(el('duplicate-status'),'');
  show(el('linked-status'),'');
  show(listStatus,'');
  // Opening an existing linked document keeps the viewer on the same admin tab.
  if (panel.open) void load();
  return () => { alive=false; controller.abort(); };
}

