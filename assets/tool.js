(function(){
  const L = CFG.labels || {};
  const m = boot();
  m.innerHTML = `
  <div class="card">
    <div class="drop" id="drop"><b>🔍 ${esc(L.pick||'')}</b>${esc(L.pickHint||'')}</div>
    <div class="note" id="name"></div>
  </div>
  <div class="card" id="c2" style="display:none">
    <h2>${esc(L.t2||'')}</h2>
    <div style="display:flex;gap:12px;align-items:flex-start">
      <canvas id="th" width="92" height="92" style="width:92px;height:92px;border-radius:12px;background:#eef1f5;flex:none"></canvas>
      <div style="flex:1;min-width:0">
        <div id="fname" style="font-weight:800;font-size:14px;word-break:break-all;line-height:1.3"></div>
        <div id="fsum" style="font-size:12px;color:#667085;margin-top:3px"></div>
        <span class="badge" id="fmtb" style="margin-top:5px"></span>
      </div>
    </div>
    <table class="t" id="tbl"></table>
    <div class="note" id="noexif" style="display:none"></div>
    <button class="btn ghost" id="cp" style="margin-top:11px">${esc(L.copy||'')}</button>
  </div>
  <div class="card"><div class="note">${esc(L.hint||'')}</div></div>`;
  let report = '';

  function kindOf(u8, dv){
    if(u8.length > 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) return 'png';
    if(u8.length > 3 && u8[0] === 0xFF && u8[1] === 0xD8) return 'jpeg';
    if(u8.length > 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 && u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return 'webp';
    if(u8.length > 6 && u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46) return 'gif';
    if(u8.length > 26 && u8[0] === 0x42 && u8[1] === 0x4D) return 'bmp';
    return 'other';
  }
  function fourcc(dv, o){ return String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3)); }

  function pngInfo(dv){
    const info = {w: 0, h: 0, bd: 0, ct: -1, il: 0, idat: 0, texts: [], chunks: []};
    try{
      let o = 8, guard = 0;
      while(o + 8 <= dv.byteLength && guard++ < 20000){
        const len = dv.getUint32(o);
        const t = fourcc(dv, o + 4);
        if(info.chunks.length < 8) info.chunks.push(t);
        if(t === 'IHDR' && o + 29 <= dv.byteLength){
          info.w = dv.getUint32(o + 8); info.h = dv.getUint32(o + 12);
          info.bd = dv.getUint8(o + 16); info.ct = dv.getUint8(o + 17); info.il = dv.getUint8(o + 20);
        } else if(t === 'IDAT'){ info.idat++; }
        else if((t === 'tEXt' || t === 'iTXt') && info.texts.length < 3 && len > 3 && len < 2000 && o + 8 + len < dv.byteLength){
          let s = '';
          const lim = Math.min(len, 300);
          for(let k = 0; k < lim; k++){
            const c = dv.getUint8(o + 8 + k);
            if(c === 0){ s += ': '; continue; }
            if(c >= 32 && c < 127) s += String.fromCharCode(c);
          }
          s = s.trim().replace(/:\s+$/, ':');
          if(s) info.texts.push(s);
        }
        o += 12 + len;
        if(t === 'IEND') break;
      }
    }catch(e){}
    return info;
  }

  function parseTiff(dv, start){
    const le = dv.getUint16(start) === 0x4949;
    if(dv.getUint16(start + 2, le) !== 42) return null;
    const ifd0 = dv.getUint32(start + 4, le);
    const out = {ifd0: {}, exif: {}, gps: {}};
    function readIFD(off, into){
      if(off <= 0 || start + off + 2 > dv.byteLength) return 0;
      const n = dv.getUint16(start + off, le);
      for(let i = 0; i < n; i++){
        const e = start + off + 2 + i * 12;
        if(e + 12 > dv.byteLength) break;
        const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le);
        const valOff = e + 8;
        const sizeOf = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8}[type] || 1;
        const total = sizeOf * count;
        let ds;
        if(total > 4){ ds = start + dv.getUint32(valOff, le); } else { ds = valOff; }
        if(ds < 0 || ds >= dv.byteLength){ into[tag] = null; continue; }
        let val = null;
        if(type === 2){
          let s = ''; const lim = Math.min(count, 400);
          for(let k = 0; k < lim; k++){
            if(ds + k >= dv.byteLength) break;
            const c = dv.getUint8(ds + k); if(c === 0) break;
            s += String.fromCharCode(c);
          }
          val = s.trim();
        } else if(type === 3){
          val = count === 1 ? dv.getUint16(ds, le) : [];
          if(count > 1){ for(let k = 0; k < Math.min(count, 8) && ds + k * 2 + 2 <= dv.byteLength; k++) val.push(dv.getUint16(ds + k * 2, le)); }
        } else if(type === 4){
          val = count === 1 ? dv.getUint32(ds, le) : null;
        } else if(type === 5){
          if(count === 1){
            const a = dv.getUint32(ds, le), b = dv.getUint32(ds + 4, le); val = b ? a / b : a;
          } else {
            val = [];
            for(let k = 0; k < Math.min(count, 8) && ds + k * 8 + 8 <= dv.byteLength; k++){
              const a = dv.getUint32(ds + k * 8, le), b = dv.getUint32(ds + k * 8 + 4, le); val.push(b ? a / b : 0);
            }
          }
        } else if(type === 10){
          const a = dv.getInt32(ds, le), b = dv.getInt32(ds + 4, le); val = b ? a / b : 0;
        } else val = count;
        into[tag] = val;
      }
      if(start + off + 2 + n * 12 + 4 > dv.byteLength) return 0;
      return dv.getUint32(start + off + 2 + n * 12, le);
    }
    try{
      readIFD(ifd0, out.ifd0);
      if(out.ifd0[0x8769]) readIFD(out.ifd0[0x8769], out.exif);
      if(out.ifd0[0x8825]) readIFD(out.ifd0[0x8825], out.gps);
    }catch(e){}
    return out;
  }

  function jpegInfo(dv){
    const info = {w: 0, h: 0, bits: 0, comp: 0, exif: null};
    try{
      let o = 2, guard = 0;
      while(o + 4 <= dv.byteLength && guard++ < 5000){
        if(dv.getUint8(o) !== 0xFF){ o++; continue; }
        const mk = dv.getUint8(o + 1);
        if(mk === 0xD8 || mk === 0x01 || (mk >= 0xD0 && mk <= 0xD7)){ o += 2; continue; }
        if(mk === 0xDA || mk === 0xD9) break;
        const len = dv.getUint16(o + 2);
        if(mk === 0xE1 && !info.exif && len >= 8 && o + 12 <= dv.byteLength){
          if(dv.getUint32(o + 4) === 0x45786966){
            const t = parseTiff(dv, o + 10);
            if(t) info.exif = t;
          }
        }
        if(((mk >= 0xC0 && mk <= 0xC3) || (mk >= 0xC5 && mk <= 0xC7) || (mk >= 0xC9 && mk <= 0xCB) || (mk >= 0xCD && mk <= 0xCF)) && !info.h && o + 10 <= dv.byteLength){
          info.bits = dv.getUint8(o + 4); info.h = dv.getUint16(o + 5); info.w = dv.getUint16(o + 7); info.comp = dv.getUint8(o + 9);
        }
        if(len < 2) break;
        o += 2 + len;
      }
    }catch(e){}
    return info;
  }

  function exifRows(t, L){
    const rows = [];
    if(!t) return rows;
    const i0 = t.ifd0 || {}, ex = t.exif || {}, gp = t.gps || {};
    const cam = [i0[0x010F], i0[0x0110]].filter(function(x){ return x; }).join(' ');
    if(cam) rows.push([L.rCamera, String(cam)]);
    if(ex[0xA434]) rows.push([L.rLens, String(ex[0xA434])]);
    const dt = ex[0x9003] || i0[0x0132];
    if(dt) rows.push([L.rDate, String(dt).replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3')]);
    const ev = ex[0x829A];
    if(typeof ev === 'number' && ev > 0){
      rows.push([L.rExp, ev >= 1 ? (Math.round(ev * 10) / 10) + ' s' : '1/' + Math.round(1 / ev) + ' s']);
    }
    if(typeof ex[0x829D] === 'number') rows.push([L.rAp, 'f/' + (Math.round(ex[0x829D] * 10) / 10)]);
    if(ex[0x8827] != null) rows.push([L.rIso, 'ISO ' + ex[0x8827]]);
    if(typeof ex[0x920A] === 'number') rows.push([L.rFocal, Math.round(ex[0x920A]) + ' mm']);
    if(i0[0x0112] != null){
      const idx = Number(i0[0x0112]) - 1;
      const names = L.ori || [];
      rows.push([L.rOri, names[idx] ? (names[idx] + ' (' + (idx + 1) + ')') : ('#' + (idx + 1))]);
    }
    if(i0[0x0131]) rows.push([L.rSoft, String(i0[0x0131])]);
    const la = gp[0x0002], lo = gp[0x0004];
    if(Array.isArray(la) && Array.isArray(lo) && la.length === 3 && lo.length === 3){
      const toDeg = function(a){ return a[0] + a[1] / 60 + a[2] / 3600; };
      let lat = toDeg(la), lon = toDeg(lo);
      if(String(gp[0x0001] || 'N').charAt(0).toUpperCase() === 'S') lat = -lat;
      if(String(gp[0x0003] || 'E').charAt(0).toUpperCase() === 'W') lon = -lon;
      if(lat || lon){
        rows.push([L.rGps, Math.abs(lat).toFixed(5) + '° ' + (lat >= 0 ? 'N' : 'S') + ', ' + Math.abs(lon).toFixed(5) + '° ' + (lon >= 0 ? 'E' : 'W')]);
      }
    }
    return rows;
  }

  function gcd(a, b){ a = Math.abs(a); b = Math.abs(b); while(b){ const t = a % b; a = b; b = t; } return a || 1; }

  function render(info){
    // info: {name, kindLabel, sizeText, modified, w, h, struct, texts, exifRows, noExif}
    const rows = [];
    rows.push({sec: L.sFile, k: L.rSize, v: info.sizeText});
    if(info.modified) rows.push({sec: null, k: L.rMod, v: info.modified});
    rows.push({sec: null, k: L.rType, v: info.kindLabel});
    const w = info.w, h = info.h;
    if(w && h){
      rows.push({sec: L.sImg, k: L.rDim, v: w + ' × ' + h + ' px' + (info.rotated ? ' · ' + (L.rRotated || '') : '')});
      rows.push({sec: null, k: L.rMp, v: (Math.round(w * h / 1e4) / 100) + ' MP'});
      const g = gcd(w, h);
      const sim = (w / g <= 40 && h / g <= 40) ? ((w / g) + ':' + (h / g) + ' · ') : '';
      rows.push({sec: null, k: L.rRatio, v: sim + (Math.round(w / h * 100) / 100) + ' : 1'});
    }
    if(info.struct) rows.push({sec: w && h ? null : L.sImg, k: L.rStruct, v: info.struct});
    if(info.texts && info.texts.length) rows.push({sec: null, k: L.rText, v: info.texts.join(' · ')});
    let html = '', lastSec = null;
    rows.forEach(function(r){
      if(r.sec && r.sec !== lastSec){ html += '<tr><th colspan="2" style="padding-top:12px;color:var(--p);font-size:11.5px;letter-spacing:.4px;text-transform:uppercase">' + esc(r.sec) + '</th></tr>'; lastSec = r.sec; }
      html += '<tr><td style="color:#667085;width:42%">' + esc(r.k) + '</td><td style="font-weight:700;word-break:break-word">' + esc(r.v) + '</td></tr>';
    });
    if(info.exifRows && info.exifRows.length){
      html += '<tr><th colspan="2" style="padding-top:12px;color:var(--p);font-size:11.5px;letter-spacing:.4px;text-transform:uppercase">' + esc(L.sExif) + '</th></tr>';
      info.exifRows.forEach(function(r){
        html += '<tr><td style="color:#667085;width:42%">' + esc(r[0]) + '</td><td style="font-weight:700;word-break:break-word">' + esc(r[1]) + '</td></tr>';
      });
    }
    $('#tbl').innerHTML = html;
    $('#fmtb').textContent = info.kindLabel;
    $('#fname').textContent = info.name;
    $('#fsum').textContent = (w && h ? (w + '×' + h + ' · ') : '') + info.sizeText;
    $('#noexif').style.display = (info.exifRows && info.exifRows.length) ? 'none' : 'block';
    $('#noexif').textContent = L.noexif || '';
    $('#c2').style.display = 'block';
    report = info.name + '\n' + rows.map(function(r){ return r.k + ': ' + r.v; }).join('\n')
      + ((info.exifRows && info.exifRows.length) ? '\n' + info.exifRows.map(function(r){ return r[0] + ': ' + r[1]; }).join('\n') : '');
  }
  function drawThumb(src){
    const cv = $('#th'), x = cv.getContext('2d');
    x.clearRect(0, 0, 92, 92);
    const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    const k = Math.max(92 / sw, 92 / sh);
    const w = sw * k, h = sh * k;
    x.drawImage(src, (92 - w) / 2, (92 - h) / 2, w, h);
  }
  const CT = {0: 'Gray', 2: 'RGB', 3: 'Indexed', 4: 'Gray+α', 6: 'RGBA'};

  function analyze(file){
    readFile(file, 'buffer').then(function(buf){
      const u8 = new Uint8Array(buf);
      const dv = new DataView(buf);
      const kind = kindOf(u8, dv);
      const info = {name: file.name, kind: kind, w: 0, h: 0, struct: '', texts: [], exifRows: [], modified: file.lastModified ? new Date(file.lastModified).toLocaleString(CFG.locale || 'en-US') : ''};
      info.sizeText = bytes(file.size);
      info.kindLabel = kind === 'jpeg' ? 'JPEG' : kind === 'png' ? 'PNG' : kind === 'webp' ? 'WebP' : kind === 'gif' ? 'GIF' : kind === 'bmp' ? 'BMP' : (file.type || '?');
      if(kind === 'png'){
        const p = pngInfo(dv);
        info.w = p.w; info.h = p.h; info.texts = p.texts;
        info.struct = p.bd + '-bit · ' + (CT[p.ct] || ('#' + p.ct)) + ' · ' + p.idat + ' IDAT' + (p.il ? ' · ' + (L.rInterlaced || 'interlaced') : '');
      } else if(kind === 'jpeg'){
        const j = jpegInfo(dv);
        info.w = j.w; info.h = j.h;
        info.struct = 'JPEG · ' + (j.bits || 8) + '-bit · ' + (j.comp || 3) + ' ch';
        if(j.exif){
          info.exifRows = exifRows(j.exif, L);
          const ori = j.exif.ifd0 && j.exif.ifd0[0x0112];
          if(ori >= 5 && ori <= 8) info.rotated = true;
        }
      } else if(kind === 'webp'){
        try{
          let o = 12, guard = 0, subs = [], cw = 0, chh = 0;
          while(o + 8 <= dv.byteLength && guard++ < 64){
            const id = fourcc(dv, o), sz = dv.getUint32(o + 4, true);
            subs.push(id.trim());
            if(id === 'VP8X' && o + 18 <= dv.byteLength){
              cw = 1 + (dv.getUint8(o + 12) | (dv.getUint8(o + 13) << 8) | (dv.getUint8(o + 14) << 16));
              chh = 1 + (dv.getUint8(o + 15) | (dv.getUint8(o + 16) << 8) | (dv.getUint8(o + 17) << 16));
            }
            if(sz < 0) break;
            o += 8 + sz + (sz & 1);
          }
          info.w = cw; info.h = chh;
          const main = subs.filter(function(s){ return s.indexOf('VP8') === 0; });
          info.struct = 'RIFF/WebP · ' + main.join(', ') + (subs.indexOf('EXIF') >= 0 ? ' · EXIF' : '') + (subs.indexOf('ALPH') >= 0 ? ' · alpha' : '');
        }catch(e){ info.struct = 'RIFF/WebP'; }
      } else if(kind === 'gif'){
        try{ info.w = dv.getUint16(6, true); info.h = dv.getUint16(8, true); }catch(e){}
        info.struct = 'GIF · LZW';
      } else if(kind === 'bmp'){
        try{ info.w = dv.getInt32(18, true); info.h = Math.abs(dv.getInt32(22, true)); info.struct = 'BMP · ' + dv.getUint16(28, true) + '-bit'; }catch(e){ info.struct = 'BMP'; }
      }
      readImage(file).then(function(img){
        if(!info.w || !info.h){ info.w = img.naturalWidth; info.h = img.naturalHeight; }
        drawThumb(img);
        render(info);
      }).catch(function(){
        if(!info.w || !info.h){ $('#c2').style.display = 'none'; toast(T('err')); return; }
        render(info);
      });
    }).catch(function(){ toast(T('err')); });
  }
  $('#drop').onclick = function(){
    pickFiles('image/*', false).then(function(fs){
      if(!fs.length) return;
      analyze(fs[0]);
      $('#name').textContent = fs[0].name;
    });
  };
  $('#cp').onclick = function(){ if(report) copyText(report); };
  const D = CFG.demo || {};
  if(isDemo()){
    const st = sampleCanvas(D.w || 1600, D.h || 1067, D.label || 'APK');
    drawThumb(st);
    const M = D.meta || {};
    const ex = [];
    [['camera', L.rCamera], ['lens', L.rLens], ['date', L.rDate], ['exp', L.rExp], ['ap', L.rAp], ['iso', L.rIso], ['focal', L.rFocal], ['ori', L.rOri], ['gps', L.rGps]].forEach(function(p){
      if(M[p[0]]) ex.push([p[1], M[p[0]]]);
    });
    render({name: D.file || 'IMG_2048.jpg', kindLabel: 'JPEG', sizeText: D.size || '3.4 MB', modified: '', w: D.w || 1600, h: D.h || 1067,
            struct: D.struct || 'JPEG · 8-bit · 3 ch', texts: [], exifRows: ex});
    $('#name').textContent = (D.file || 'IMG_2048.jpg') + ' · ' + (D.w || 1600) + ' × ' + (D.h || 1067) + ' px';
  } else {
    $('#name').textContent = L.noimg || '';
  }
  window.__mv = {jpegInfo: jpegInfo, pngInfo: pngInfo, exifRows: exifRows, kindOf: kindOf};
})();
