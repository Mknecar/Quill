const Art = (() => {
  const paths = {
    plan: 'M4 4h6v7H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 15h6v5H4z',
    calendar:
      'M4 5h16a1 1 0 0 1 1 1v14H3V6a1 1 0 0 1 1-1ZM3 10h18M8 3v4M16 3v4M7 14h2m3 0h2m3 0h.2M7 17h2m3 0h2',
    bid: 'M4 20v-7M10 20V5m6 15V9M22 20V3',
    progress: 'M2 8l10-5 10 5-10 5L2 8Zm4 3v6l6 3 6-3v-6M22 8v8',
    data: 'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0v12c0 4.7 18 4.7 18 0V6M3 12c0 4.7 18 4.7 18 0',
    help: 'M12 3a9 9 0 1 0 .01 0M9.2 9a2.8 2.8 0 1 1 4 2.55c-1.1.55-1.2 1.05-1.2 2.05M12 17h.01',
    add: 'M12 5v14M5 12h14',
    close: 'm6 6 12 12M6 18 18 6',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    next: 'm9 6 6 6-6 6',
    check: 'm4 12 5 5L20 6',
    import: 'M3 14v5a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-5M12 15V3M7 8l5-5 5 5',
    download: 'M3 14v5a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-5M12 3v12m-5-5 5 5 5-5',
    lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    clock: 'M12 3a9 9 0 1 0 .01 0M12 7v6l3 2',
    edit: 'm4 16 12-12a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1 1-5ZM14 6l4 4',
    copy: 'M8 8h12v13H8zM4 15V4h11',
    book: 'M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1V5Zm9 1v14',
    settings:
      'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    plane: 'm3 10 18-7-7 18-3-8-8-3Zm8 3L21 3',
    blank: 'M6 3h8l5 5v13H6zM14 3v6h5M9 13h6m-6 4h4',
    school: 'm2 8 10-5 10 5H2Zm1 12h18M6 11v6m4-6v6m4-6v6m4-6v6',
    warn: 'M12 3 2 20h20L12 3ZM12 9v5m0 3h.1',
    search: 'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
    undo: 'M9 5 3 11l6 6M3 11h11c4 0 7 3 7 7',
    save: 'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
    exit: 'M10 4H4v16h6m5-13 5 5-5 5m-6-5h11',
    drop: 'M5 7h14M9 7V4h6v3M6 7l1 14h10l1-14M10 10v7m4-7v7',
    pin: 'M6 3h12v18l-6-4-6 4z',
    eye: 'M2 12Q12 -3 22 12 12 27 2 12ZM15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
    down: 'm6 9 6 6 6-6',
  };
  function icon(k, n = 18) {
    return (
      '<svg aria-hidden="true" width="' +
      n +
      '" height="' +
      n +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      paths[k] +
      '"/></svg>'
    );
  }
  const hero =
    '<svg class="art" viewBox="0 0 510 310" fill="none" aria-hidden="true">' +
    '<defs><linearGradient id="blue" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#659fff"/><stop offset=".6" stop-color="#245dec"/><stop offset="1" stop-color="#1038b4"/></linearGradient>' +
    '<linearGradient id="paper" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#d9ebff"/></linearGradient>' +
    '<linearGradient id="tip" x1="0" y1=".4" x2="1" y2="0"><stop stop-color="#133bc5"/><stop offset="1" stop-color="#3497ff"/></linearGradient><linearGradient id="cool" x1=".1" y1=".88" x2=".96" y2=".05"><stop stop-color="#2679f2"/><stop offset=".63" stop-color="#5cb8ff"/><stop offset="1" stop-color="#b8f3ff"/></linearGradient>' +
    '<filter id="sh" x="-50%" y="-50%" width="210%" height="250%"><feDropShadow dx="2" dy="13" stdDeviation="13" flood-color="#224aab" flood-opacity=".18"/></filter></defs>' +
    '<circle cx="314" cy="151" r="139" fill="#d5e7ff"/><g stroke="#fff" stroke-width="1.1"><circle cx="314" cy="151" r="156"/><circle cx="314" cy="151" r="182" opacity=".72"/></g>' +
    '<g transform="matrix(.92 .14 -.12 .91 155 58)" filter="url(#sh)"><rect y="8" width="224" height="184" rx="19" fill="#9ebff3"/><rect width="224" height="184" rx="19" fill="url(#paper)"/>' +
    '<path d="M0 20Q0 0 20 0H204Q224 0 224 20V48H0Z" fill="url(#blue)"/><path d="M38 -4V20M183 -4V20" stroke="#103dba" stroke-width="15" stroke-linecap="round"/>' +
    '<path d="M38 -8V15M183 -8V15" stroke="white" stroke-width="9" stroke-linecap="round"/><g fill="#cee1fc">' +
    Array.from(
      { length: 15 },
      (_, i) =>
        '<rect x="' +
        (19 + (i % 5) * 39) +
        '" y="' +
        (65 + Math.floor(i / 5) * 35) +
        '" width="29" height="23" rx="6" ' +
        ([1, 5, 8, 12].includes(i) ? 'fill="#7caaff"' : '') +
        '/>'
    ).join('') +
    '</g>' +
    '<rect x="58" y="100" width="29" height="23" rx="6" fill="#2467f6"/><path d="m65 112 5 4 10-10" stroke="#fff" stroke-linecap="round" stroke-width="3"/></g>' +
    '<path d="M34 245C73 217 105 211 100 231S64 261 89 235C110 215 151 236 177 226Q205 207 218 216C223 220 203 226 196 223Q219 234 258 212" stroke="#2566dd" stroke-width="3.2" stroke-linecap="round"/>' +
    '<g filter="url(#sh)"><g transform="translate(208 -18) scale(2.21)">' +
    '<path fill="url(#tip)" d="M22 104Q26 91 34 79Q31 60 45 45L48 58L50 40Q70 21 108 17Q79 40 58 65Q35 91 26 105Q23 108 22 104Z"/>' +
    '<path fill="url(#cool)" d="M108 17Q105 39 93 55L73 63L88 63Q72 87 44 86Q66 51 108 17Z"/>' +
    '<path fill="#f2faff" d="M33.5 85.5Q60 47 108 17Q64 50 41 86Z"/>' +
    '<path fill="#153fa9" d="M22 105Q26 95 32 86L41 85Q34 99 22 105Z"/>' +
    '<path fill="#ffda80" d="M22 105Q29 101 33 97L31 93Q26 98 22 105Z"/>' +
    '</g></g>' +
    '<path d="M97 66v24m-12-12h24M431 225v18m-9-9h18" stroke="#6c9df5" stroke-width="3" stroke-linecap="round"/><circle cx="135" cy="36" r="4" fill="#3bbdda"/><circle cx="384" cy="254" r="6" fill="#4185fc"/></svg>';
  return { icon, hero };
})();
