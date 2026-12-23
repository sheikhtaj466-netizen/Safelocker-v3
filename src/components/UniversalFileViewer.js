// File: src/components/UniversalFileViewer.js
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View, Text, StyleSheet, Modal, TouchableOpacity, ScrollView,
  ActivityIndicator, TextInput, Platform, Keyboard
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';

import PremiumZoomViewer from './PremiumZoomViewer';

let WebViewComponent = null;
try {
  WebViewComponent = require('react-native-webview').WebView;
} catch (e) {
  WebViewComponent = null;
}

const PDFJS_DIR = `${FileSystem.documentDirectory}safelocker_pdfjs/`;
const PDFJS_LIB_FILE = `${PDFJS_DIR}pdf.min.js`;
const PDFJS_WORKER_FILE = `${PDFJS_DIR}pdf.worker.min.js`;
const PDFJS_CDN_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_CDN_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const CODE_TEXT_EXTS = ['txt', 'md', 'csv', 'json', 'js', 'jsx', 'ts', 'tsx', 'py', 'html', 'htm', 'css', 'xml', 'log', 'yml', 'yaml', 'ini', 'env', 'sql', 'sh', 'java', 'c', 'cpp', 'kt', 'php'];
const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
const SHEET_EXTS = ['xlsx', 'xls', 'csv'];

const formatBytes = (bytes) => {
  if (!+bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

const formatDate = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const decodeXmlEntities = (str = '') =>
  str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

const extractDocxParagraphs = (xml = '') => {
  const paras = xml.split(/<\/w:p>/g);
  const out = [];
  for (const p of paras) {
    const isHeading = /w:pStyle[^>]*w:val="Heading/i.test(p) || /<w:b\b/i.test(p);
    const runs = p.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    const text = runs.map(r => decodeXmlEntities(r.replace(/<[^>]+>/g, ''))).join('').trim();
    if (text) out.push({ text, isHeading });
  }
  return out;
};

const extractPptxSlideText = (xml = '') => {
  const paras = xml.split(/<\/a:p>/g);
  const lines = [];
  for (const p of paras) {
    const runs = p.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) || [];
    const text = runs.map(r => decodeXmlEntities(r.replace(/<[^>]+>/g, ''))).join('').trim();
    if (text) lines.push(text);
  }
  return lines;
};

const PDFJS_VIEWER_FILE = `${PDFJS_DIR}viewer_v2.html`;

const preparePdfViewerFile = async (isDark, primaryColor) => {
  await FileSystem.makeDirectoryAsync(PDFJS_DIR, { intermediates: true }).catch(() => {});
  const [libInfo, workerInfo] = await Promise.all([
    FileSystem.getInfoAsync(PDFJS_LIB_FILE),
    FileSystem.getInfoAsync(PDFJS_WORKER_FILE)
  ]);

  if (!libInfo.exists || (libInfo.size || 0) < 50000) {
    const dl = await FileSystem.downloadAsync(PDFJS_CDN_LIB, PDFJS_LIB_FILE);
    if (!dl || dl.status !== 200) throw new Error('OFFLINE_ENGINE');
  }
  if (!workerInfo.exists || (workerInfo.size || 0) < 50000) {
    await FileSystem.downloadAsync(PDFJS_CDN_WORKER, PDFJS_WORKER_FILE).catch(() => {});
  }

  const bg = isDark ? '#020617' : '#F1F5F9';
  const textCol = isDark ? '#F8FAFC' : '#0F172A';
  const subCol = isDark ? '#94A3B8' : '#64748B';

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  html, body { width: 100%; height: 100%; background: ${bg}; color: ${textCol}; font-family: -apple-system, BlinkMacSystemFont, sans-serif; overflow: hidden; }
  #viewport {
    width: 100%;
    height: 100%;
    overflow: auto;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    touch-action: pan-x pan-y;
  }
  #scrollStage {
    min-width: 100%;
    width: max-content;
    padding: 14px 12px 110px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }
  .pageCard {
    background: #FFFFFF;
    border-radius: 10px;
    overflow: hidden;
    box-shadow: 0 6px 20px rgba(0,0,0,${isDark ? '0.45' : '0.10'});
    position: relative;
    flex-shrink: 0;
  }
  .pageCard canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .pageBadge {
    position: absolute;
    bottom: 8px;
    right: 10px;
    background: rgba(15,23,42,0.72);
    color: #FFF;
    font-size: 10px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 99px;
    pointer-events: none;
  }
  #statusBox {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    background: ${bg};
    z-index: 30;
    padding: 24px;
    text-align: center;
  }
  .spinner {
    width: 34px;
    height: 34px;
    border: 3px solid ${primaryColor}30;
    border-top-color: ${primaryColor};
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  .msgTitle { font-size: 15px; font-weight: 800; color: ${textCol}; }
  .msgSub { font-size: 12.5px; color: ${subCol}; }
</style>
</head>
<body>
  <div id="statusBox">
    <div class="spinner"></div>
    <div class="msgTitle" id="statusText">Rendering PDF...</div>
    <div class="msgSub">Offline AES-256 Preview</div>
  </div>
  <div id="viewport"><div id="scrollStage"></div></div>
  <script src="./pdf.min.js"></script>
  <script>
    (function() {
      const send = (obj) => { try { window.ReactNativeWebView.postMessage(JSON.stringify(obj)); } catch (e) {} };
      if (typeof pdfjsLib === 'undefined') {
        send({ type: 'ERROR', message: 'PDF engine failed to load.' });
        return;
      }
      pdfjsLib.GlobalWorkerOptions.workerSrc = './pdf.worker.min.js';

      const viewport = document.getElementById('viewport');
      const stage = document.getElementById('scrollStage');
      const statusBox = document.getElementById('statusBox');
      const statusText = document.getElementById('statusText');

      const MIN_SCALE = 0.75;
      const MAX_SCALE = 4.0;
      const MAX_CANVAS_PX = 1800;
      const DPR = Math.min(window.devicePixelRatio || 2, 2.2);

      let pdfDoc = null;
      let rawBytes = null;
      let chunks = [];
      let pages = [];
      let currentScale = 1.0;
      let baseWidth = Math.max(window.innerWidth - 24, 260);

      let isPinching = false;
      let pinchStartDist = 0;
      let pinchStartScale = 1.0;
      let lastMidX = 0;
      let lastMidY = 0;
      let lastZoomNotify = 0;

      let tapStartX = 0, tapStartY = 0, tapMoved = false, wasPinchGesture = false;
      let lastTapTime = 0, lastTapX = 0, lastTapY = 0;

      let crispTimer = null;
      let scrollTimer = null;
      let renderQueueRunning = false;
      let needsRenderPass = false;

      const b64ToUint8 = (b64) => {
        const bin = atob(b64);
        const len = bin.length;
        const arr = new Uint8Array(len);
        for (let i = 0; i < len; i++) arr[i] = bin.charCodeAt(i);
        return arr;
      };

      const notifyZoom = (force) => {
        const now = Date.now();
        if (force || now - lastZoomNotify > 70) {
          lastZoomNotify = now;
          send({ type: 'ZOOM_CHANGE', zoom: Math.round(currentScale * 100) });
        }
      };

      const applyVisualScale = (targetScale, focalX, focalY, panDx = 0, panDy = 0) => {
        const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, targetScale));
        const ratio = clamped / currentScale;

        const oldScrollLeft = viewport.scrollLeft;
        const oldScrollTop = viewport.scrollTop;

        currentScale = clamped;
        const cardW = Math.round(baseWidth * currentScale);

        for (let i = 0; i < pages.length; i++) {
          const p = pages[i];
          p.card.style.width = cardW + 'px';
          p.card.style.height = Math.round(cardW * p.ratio) + 'px';
        }

        const nextLeft = (oldScrollLeft + focalX) * ratio - focalX - panDx;
        const nextTop = (oldScrollTop + focalY) * ratio - focalY - panDy;
        viewport.scrollLeft = Math.max(0, nextLeft);
        viewport.scrollTop = Math.max(0, nextTop);
        notifyZoom(false);
      };

      const animateZoomTo = (targetScale, focalX, focalY) => {
        const startScale = currentScale;
        const clampedTarget = Math.min(MAX_SCALE, Math.max(MIN_SCALE, targetScale));
        const duration = 190;
        const startTime = performance.now();

        const step = (now) => {
          const t = Math.min(1, (now - startTime) / duration);
          const ease = 1 - Math.pow(1 - t, 3);
          const next = startScale + (clampedTarget - startScale) * ease;
          applyVisualScale(next, focalX, focalY);
          if (t < 1) {
            requestAnimationFrame(step);
          } else {
            notifyZoom(true);
            scheduleCrispRender(120);
          }
        };
        requestAnimationFrame(step);
      };

      const renderSinglePage = async (p) => {
        if (!pdfDoc || isPinching) return;
        const desiredCssW = baseWidth * currentScale;
        const targetPxW = Math.min(Math.round(desiredCssW * DPR), MAX_CANVAS_PX);

        if (p.renderedWidth > 0 && Math.abs(targetPxW - p.renderedWidth) / p.renderedWidth < 0.16) {
          return;
        }

        try {
          if (p.renderTask) {
            try { p.renderTask.cancel(); } catch (e) {}
            p.renderTask = null;
          }
          const page = await pdfDoc.getPage(p.num);
          const unscaled = page.getViewport({ scale: 1 });
          const renderScale = targetPxW / unscaled.width;
          const vp = page.getViewport({ scale: renderScale });

          const off = document.createElement('canvas');
          off.width = Math.max(1, Math.floor(vp.width));
          off.height = Math.max(1, Math.floor(vp.height));
          const offCtx = off.getContext('2d', { alpha: false });
          offCtx.fillStyle = '#FFFFFF';
          offCtx.fillRect(0, 0, off.width, off.height);

          const task = page.render({ canvasContext: offCtx, viewport: vp });
          p.renderTask = task;
          await task.promise;
          p.renderTask = null;

          // Atomic swap so page never flashes white during zoom upgrade
          p.canvas.width = off.width;
          p.canvas.height = off.height;
          const mainCtx = p.canvas.getContext('2d', { alpha: false });
          mainCtx.drawImage(off, 0, 0);
          off.width = 0;
          off.height = 0;
          p.renderedWidth = targetPxW;
        } catch (err) {
          p.renderTask = null;
        }
      };

      const runVisibleRenderPass = async () => {
        if (!pdfDoc || isPinching) return;
        if (renderQueueRunning) {
          needsRenderPass = true;
          return;
        }
        renderQueueRunning = true;

        try {
          const vTop = viewport.scrollTop;
          const vH = viewport.clientHeight || window.innerHeight;
          const renderTop = vTop - vH * 0.7;
          const renderBot = vTop + vH * 1.7;
          const keepTop = vTop - vH * 2.8;
          const keepBot = vTop + vH * 3.8;

          const toRender = [];
          for (let i = 0; i < pages.length; i++) {
            const p = pages[i];
            const pTop = p.card.offsetTop;
            const pBot = pTop + p.card.offsetHeight;

            if (pBot < keepTop || pTop > keepBot) {
              // Recycle far-away page GPU memory to prevent Android OOM crash
              if (p.renderedWidth > 0) {
                if (p.renderTask) { try { p.renderTask.cancel(); } catch (e) {} p.renderTask = null; }
                p.canvas.width = 1;
                p.canvas.height = 1;
                p.renderedWidth = 0;
              }
            } else if (pBot >= renderTop && pTop <= renderBot) {
              toRender.push(p);
            }
          }

          for (let i = 0; i < toRender.length; i++) {
            if (isPinching) break;
            await renderSinglePage(toRender[i]);
          }
        } finally {
          renderQueueRunning = false;
          if (needsRenderPass && !isPinching) {
            needsRenderPass = false;
            runVisibleRenderPass();
          }
        }
      };

      const scheduleCrispRender = (delayMs = 200) => {
        clearTimeout(crispTimer);
        crispTimer = setTimeout(() => { runVisibleRenderPass(); }, delayMs);
      };

      const setupDocumentLayout = async () => {
        stage.innerHTML = '';
        pages = [];
        currentScale = 1.0;
        baseWidth = Math.max(window.innerWidth - 24, 260);
        const total = pdfDoc.numPages;

        // Read first page aspect ratio as instant default, refine per page cleanly
        const firstPage = await pdfDoc.getPage(1);
        const firstVp = firstPage.getViewport({ scale: 1 });
        const defaultRatio = firstVp.height / firstVp.width;

        for (let num = 1; num <= total; num++) {
          let ratio = defaultRatio;
          if (num <= 12 && num > 1) {
            try {
              const pg = await pdfDoc.getPage(num);
              const vp = pg.getViewport({ scale: 1 });
              ratio = vp.height / vp.width;
            } catch (e) {}
          }

          const card = document.createElement('div');
          card.className = 'pageCard';
          card.id = 'page-' + num;
          card.style.width = Math.round(baseWidth) + 'px';
          card.style.height = Math.round(baseWidth * ratio) + 'px';

          const canvas = document.createElement('canvas');
          const badge = document.createElement('div');
          badge.className = 'pageBadge';
          badge.textContent = num + ' / ' + total;

          card.appendChild(canvas);
          card.appendChild(badge);
          stage.appendChild(card);

          pages.push({ num, ratio, card, canvas, renderedWidth: 0, renderTask: null });
        }

        await renderSinglePage(pages[0]);
        statusBox.style.display = 'none';
        send({ type: 'READY', numPages: total });
        notifyZoom(true);
        scheduleCrispRender(120);
      };

      const openPdf = async (password) => {
        try {
          statusBox.style.display = 'flex';
          statusText.textContent = 'Opening PDF...';
          try {
            pdfDoc = await pdfjsLib.getDocument({
              data: rawBytes.slice(),
              password: password || undefined,
              disableWorker: false
            }).promise;
          } catch (workerErr) {
            if (workerErr && (workerErr.name === 'PasswordException' || String(workerErr.message || '').toLowerCase().includes('password'))) {
              throw workerErr;
            }
            pdfDoc = await pdfjsLib.getDocument({
              data: rawBytes.slice(),
              password: password || undefined,
              disableWorker: true
            }).promise;
          }
          await setupDocumentLayout();
        } catch (err) {
          if (err && (err.name === 'PasswordException' || String(err.message || '').toLowerCase().includes('password'))) {
            statusBox.style.display = 'none';
            send({ type: 'NEED_PASSWORD', incorrect: err.code === 2 });
          } else {
            send({ type: 'ERROR', message: err?.message || 'Could not render PDF' });
          }
        }
      };

      // FREE 2-FINGER PINCH + PAN + SMART DOUBLE-TAP ZOOM
      viewport.addEventListener('touchstart', (e) => {
        if (!pdfDoc) return;
        if (e.touches.length === 2) {
          e.preventDefault();
          isPinching = true;
          wasPinchGesture = true;
          clearTimeout(crispTimer);
          const t0 = e.touches[0], t1 = e.touches[1];
          pinchStartDist = Math.max(10, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
          pinchStartScale = currentScale;
          lastMidX = (t0.clientX + t1.clientX) / 2;
          lastMidY = (t0.clientY + t1.clientY) / 2;
        } else if (e.touches.length === 1) {
          wasPinchGesture = false;
          tapMoved = false;
          tapStartX = e.touches[0].clientX;
          tapStartY = e.touches[0].clientY;
        }
      }, { passive: false });

      viewport.addEventListener('touchmove', (e) => {
        if (!pdfDoc) return;
        if (isPinching && e.touches.length === 2) {
          e.preventDefault();
          const t0 = e.touches[0], t1 = e.touches[1];
          const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
          const midX = (t0.clientX + t1.clientX) / 2;
          const midY = (t0.clientY + t1.clientY) / 2;
          const dx = midX - lastMidX;
          const dy = midY - lastMidY;
          lastMidX = midX;
          lastMidY = midY;
          const nextScale = pinchStartScale * (dist / pinchStartDist);
          applyVisualScale(nextScale, midX, midY, dx, dy);
        } else if (e.touches.length === 1) {
          if (Math.hypot(e.touches[0].clientX - tapStartX, e.touches[0].clientY - tapStartY) > 10) {
            tapMoved = true;
          }
        }
      }, { passive: false });

      viewport.addEventListener('touchend', (e) => {
        if (!pdfDoc) return;
        if (isPinching && e.touches.length < 2) {
          isPinching = false;
          notifyZoom(true);
          scheduleCrispRender(220);
          return;
        }
        if (!wasPinchGesture && !tapMoved && e.touches.length === 0 && e.changedTouches.length === 1) {
          const now = Date.now();
          const tx = e.changedTouches[0].clientX;
          const ty = e.changedTouches[0].clientY;
          if (now - lastTapTime < 280 && Math.hypot(tx - lastTapX, ty - lastTapY) < 34) {
            lastTapTime = 0;
            const target = currentScale > 1.25 ? 1.0 : 2.2;
            animateZoomTo(target, tx, ty);
          } else {
            lastTapTime = now;
            lastTapX = tx;
            lastTapY = ty;
          }
        }
      }, { passive: true });

      viewport.addEventListener('touchcancel', () => {
        if (isPinching) {
          isPinching = false;
          notifyZoom(true);
          scheduleCrispRender(220);
        }
      }, { passive: true });

      // Track visible page + lazy-load pages as user scrolls
      viewport.addEventListener('scroll', () => {
        if (!pdfDoc || isPinching) return;
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          const topRef = viewport.scrollTop + 120;
          let current = 1;
          for (let i = 0; i < pages.length; i++) {
            if (pages[i].card.offsetTop <= topRef) current = pages[i].num;
          }
          send({ type: 'PAGE_CHANGE', page: current });
          runVisibleRenderPass();
        }, 110);
      }, { passive: true });

      const onMsg = (raw) => {
        try {
          const msg = JSON.parse(raw);
          if (msg.type === 'CHUNK') {
            chunks.push(msg.data);
          } else if (msg.type === 'CHUNK_DONE') {
            rawBytes = b64ToUint8(chunks.join(''));
            chunks = [];
            openPdf();
          } else if (msg.type === 'PASSWORD') {
            openPdf(msg.password);
          } else if (msg.type === 'SET_ZOOM') {
            animateZoomTo(msg.scale, viewport.clientWidth / 2, viewport.clientHeight / 2);
          } else if (msg.type === 'GO_PAGE') {
            const target = document.getElementById('page-' + msg.page);
            if (target) {
              viewport.scrollTo({ top: Math.max(0, target.offsetTop - 12), behavior: 'smooth' });
              scheduleCrispRender(250);
            }
          }
        } catch (e) {}
      };

      document.addEventListener('message', (e) => onMsg(e.data));
      window.addEventListener('message', (e) => onMsg(e.data));
      send({ type: 'WEBVIEW_BOOTED' });
    })();
  </script>
</body>
</html>`;

  await FileSystem.writeAsStringAsync(PDFJS_VIEWER_FILE, html, { encoding: FileSystem.EncodingType.UTF8 });
  return `${PDFJS_VIEWER_FILE}?v=${Date.now()}`;
};

export default function UniversalFileViewer({
  visible,
  file,
  resolvedUri,
  folderName,
  isDark,
  primaryColor,
  isBackup,
  iconMeta,
  onClose,
  onShare,
  onOpenExternal,
  onCopySuccess
}) {
  const insets = useSafeAreaInsets();
  const webViewRef = useRef(null);

  const [mode, setMode] = useState('loading'); // loading | pdf | text | docx | sheet | pptx | zip | image | document
  const [statusMsg, setStatusMsg] = useState('Opening file...');
  const [fallbackNote, setFallbackNote] = useState('');

  // PDF states
  const [pdfViewerUri, setPdfViewerUri] = useState('');
  const pdfBase64Ref = useRef('');
  const chunkAbortRef = useRef(false);
  const [pdfPages, setPdfPages] = useState(0);
  const [pdfCurrentPage, setPdfCurrentPage] = useState(1);
  const [pdfZoom, setPdfZoom] = useState(100);
  const [pdfPasswordModal, setPdfPasswordModal] = useState({ visible: false, wrong: false });
  const [pdfPasswordInput, setPdfPasswordInput] = useState('');

  // Text / Docx / PPTX / Sheet / Zip states
  const [textContent, setTextContent] = useState('');
  const [docxParas, setDocxParas] = useState([]);
  const [slides, setSlides] = useState([]);
  const [sheetData, setSheetData] = useState({ names: [], active: '', rows: [] });
  const [zipEntries, setZipEntries] = useState([]);

  // Reader toolbar states
  const [fontSize, setFontSize] = useState(14);
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [wordWrap, setWordWrap] = useState(true);
  const [searchVisible, setSearchVisible] = useState(false);
  const [searchText, setSearchText] = useState('');

  const ext = useMemo(
    () => (file?.extension || file?.name?.split('.').pop() || 'file').toLowerCase(),
    [file]
  );

  useEffect(() => {
    if (!visible || !file) {
      chunkAbortRef.current = true;
      pdfBase64Ref.current = '';
      setPdfViewerUri('');
      return;
    }
    let cancelled = false;
    chunkAbortRef.current = false;

    const resetAndLoad = async () => {
      setMode('loading');
      setStatusMsg('Decrypting preview...');
      setFallbackNote('');
      setPdfViewerUri('');
      pdfBase64Ref.current = '';
      setPdfPages(0);
      setPdfCurrentPage(1);
      setPdfZoom(100);
      setPdfPasswordModal({ visible: false, wrong: false });
      setPdfPasswordInput('');
      setSearchVisible(false);
      setSearchText('');
      setFontSize(14);

      if (isBackup) {
        setMode('document');
        return;
      }

      if (!resolvedUri) {
        setFallbackNote('File not found on local storage.');
        setMode('document');
        return;
      }

      try {
        // 1. IMAGES
        if (IMAGE_EXTS.includes(ext)) {
          setMode('image');
          return;
        }

        // 2. PDF (Interactive Zoomable Reader)
        if (ext === 'pdf') {
          if (!WebViewComponent) {
            setFallbackNote('Install react-native-webview to unlock built-in PDF zoom reader.');
            setMode('document');
            return;
          }
          if ((file.size || 0) > 20 * 1024 * 1024) {
            setFallbackNote('PDF is larger than 20 MB. Use Open Externally for smooth viewing.');
            setMode('document');
            return;
          }
          setStatusMsg('Loading PDF engine...');
          const [viewerUri, b64] = await Promise.all([
            preparePdfViewerFile(isDark, primaryColor),
            FileSystem.readAsStringAsync(resolvedUri, { encoding: FileSystem.EncodingType.Base64 })
          ]);
          if (cancelled) return;
          pdfBase64Ref.current = b64;
          setPdfViewerUri(viewerUri);
          setMode('pdf');
          return;
        }

        // 3. EXCEL & CSV SPREADSHEETS
        if (SHEET_EXTS.includes(ext)) {
          if ((file.size || 0) > 10 * 1024 * 1024) {
            setFallbackNote('Spreadsheet exceeds 10 MB preview limit.');
            setMode('document');
            return;
          }
          setStatusMsg('Parsing spreadsheet...');
          const b64 = await FileSystem.readAsStringAsync(resolvedUri, { encoding: FileSystem.EncodingType.Base64 });
          const wb = XLSX.read(b64, { type: 'base64' });
          const names = wb.SheetNames || [];
          const first = names[0] || '';
          const rows = first ? XLSX.utils.sheet_to_json(wb.Sheets[first], { header: 1, defval: '' }) : [];
          if (!cancelled) {
            setSheetData({ names, active: first, rows, wb });
            setMode('sheet');
          }
          return;
        }

        // 4. WORD DOCX
        if (ext === 'docx') {
          setStatusMsg('Reading Word document...');
          const b64 = await FileSystem.readAsStringAsync(resolvedUri, { encoding: FileSystem.EncodingType.Base64 });
          const zip = await JSZip.loadAsync(b64, { base64: true });
          const docFile = zip.file('word/document.xml');
          if (!docFile) throw new Error('Invalid DOCX');
          const xml = await docFile.async('string');
          const paras = extractDocxParagraphs(xml);
          if (!cancelled) {
            setDocxParas(paras);
            setTextContent(paras.map(p => p.text).join('\n\n'));
            setMode('docx');
          }
          return;
        }

        // 5. POWERPOINT PPTX
        if (ext === 'pptx') {
          setStatusMsg('Reading slides...');
          const b64 = await FileSystem.readAsStringAsync(resolvedUri, { encoding: FileSystem.EncodingType.Base64 });
          const zip = await JSZip.loadAsync(b64, { base64: true });
          const slideKeys = Object.keys(zip.files)
            .filter(k => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
            .sort((a, b) => Number(a.match(/\d+/)?.[0] || 0) - Number(b.match(/\d+/)?.[0] || 0));
          const parsedSlides = [];
          for (let i = 0; i < slideKeys.length; i++) {
            const xml = await zip.file(slideKeys[i]).async('string');
            parsedSlides.push({ index: i + 1, lines: extractPptxSlideText(xml) });
          }
          if (!cancelled) {
            setSlides(parsedSlides);
            setMode('pptx');
          }
          return;
        }

        // 6. ZIP ARCHIVE EXPLORER
        if (ext === 'zip') {
          if ((file.size || 0) > 25 * 1024 * 1024) {
            setFallbackNote('Archive is larger than 25 MB preview limit.');
            setMode('document');
            return;
          }
          setStatusMsg('Inspecting archive...');
          const b64 = await FileSystem.readAsStringAsync(resolvedUri, { encoding: FileSystem.EncodingType.Base64 });
          const zip = await JSZip.loadAsync(b64, { base64: true });
          const entries = Object.values(zip.files)
            .filter(f => !f.dir && !f.name.startsWith('__MACOSX'))
            .map(f => ({
              name: f.name,
              size: f._data?.uncompressedSize || 0
            }))
            .sort((a, b) => a.name.localeCompare(b.name));
          if (!cancelled) {
            setZipEntries(entries);
            setMode('zip');
          }
          return;
        }

        // 7. CODE & TEXT FILES
        if (CODE_TEXT_EXTS.includes(ext)) {
          if ((file.size || 0) > 2 * 1024 * 1024) {
            setFallbackNote('Text file is larger than 2 MB. Open externally for full view.');
            setMode('document');
            return;
          }
          const txt = await FileSystem.readAsStringAsync(resolvedUri, { encoding: FileSystem.EncodingType.UTF8 });
          if (!cancelled) {
            setTextContent(txt);
            setMode('text');
          }
          return;
        }

        setMode('document');
      } catch (err) {
        if (!cancelled) {
          if (err?.message === 'OFFLINE_ENGINE') {
            setFallbackNote('Connect to internet once to cache the offline PDF engine, or tap Open Externally.');
          } else {
            setFallbackNote('Preview unavailable for this file format. You can open it externally.');
          }
          setMode('document');
        }
      }
    };

    resetAndLoad();
    return () => {
      cancelled = true;
      chunkAbortRef.current = true;
      pdfBase64Ref.current = '';
    };
  }, [visible, file?.id, resolvedUri, ext, isDark, primaryColor, isBackup]);

  const sendPdfInChunks = async () => {
    const data = pdfBase64Ref.current;
    if (!webViewRef.current || !data) return;
    const chunkSize = 120000;
    for (let i = 0; i < data.length; i += chunkSize) {
      if (chunkAbortRef.current || !webViewRef.current) return;
      webViewRef.current.postMessage(JSON.stringify({ type: 'CHUNK', data: data.slice(i, i + chunkSize) }));
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    if (!chunkAbortRef.current && webViewRef.current) {
      webViewRef.current.postMessage(JSON.stringify({ type: 'CHUNK_DONE' }));
    }
    // Free Base64 copy from Hermes RAM immediately after transfer
    pdfBase64Ref.current = '';
  };

  const handleWebViewMessage = (event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'WEBVIEW_BOOTED') {
        sendPdfInChunks();
      } else if (msg.type === 'READY') {
        setPdfPages(msg.numPages || 1);
        setPdfPasswordModal({ visible: false, wrong: false });
      } else if (msg.type === 'PAGE_CHANGE') {
        setPdfCurrentPage(msg.page || 1);
      } else if (msg.type === 'ZOOM_CHANGE') {
        setPdfZoom(msg.zoom || 100);
      } else if (msg.type === 'NEED_PASSWORD') {
        setPdfPasswordModal({ visible: true, wrong: !!msg.incorrect });
      } else if (msg.type === 'ERROR') {
        setFallbackNote(msg.message || 'Could not render this PDF internally.');
        setMode('document');
      }
    } catch (e) {}
  };

  const submitPdfPassword = () => {
    if (!pdfPasswordInput) return;
    Keyboard.dismiss();
    setPdfPasswordModal({ visible: false, wrong: false });
    webViewRef.current?.postMessage(JSON.stringify({ type: 'PASSWORD', password: pdfPasswordInput }));
  };

  const setPdfScale = (scale) => {
    Haptics.selectionAsync();
    webViewRef.current?.postMessage(JSON.stringify({ type: 'SET_ZOOM', scale }));
  };

  const jumpPdfPage = (pageNum) => {
    const clamped = Math.max(1, Math.min(pdfPages || 1, pageNum));
    Haptics.selectionAsync();
    setPdfCurrentPage(clamped);
    webViewRef.current?.postMessage(JSON.stringify({ type: 'GO_PAGE', page: clamped }));
  };

  const switchSheet = (name) => {
    if (!sheetData.wb) return;
    Haptics.selectionAsync();
    const rows = XLSX.utils.sheet_to_json(sheetData.wb.Sheets[name], { header: 1, defval: '' });
    setSheetData(prev => ({ ...prev, active: name, rows }));
  };

  const handleCopyText = async () => {
    if (!textContent) return;
    await Clipboard.setStringAsync(textContent);
    onCopySuccess?.();
  };

  if (!visible || !file) return null;

  const canSearch = mode === 'text' || mode === 'docx';

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: isDark ? '#020617' : '#F8FAFC' }}>
        <View style={{ flex: 1, paddingTop: insets.top }}>
          {/* TOP HEADER */}
          <View style={[styles.header, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
            <TouchableOpacity activeOpacity={0.7} onPress={onClose} style={[styles.topBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
              <Feather name="arrow-left" size={19} color={isDark ? '#F8FAFC' : '#0F172A'} />
            </TouchableOpacity>

            <View style={{ flex: 1, marginHorizontal: 12 }}>
              <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 15, fontWeight: '800', paddingRight: 8 }} numberOfLines={1}>
                {`${file.name || ''}\u00A0`}
              </Text>
              <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 11, fontWeight: '700', marginTop: 1 }}>
                {ext.toUpperCase()} • {formatBytes(file.size)} • {mode === 'pdf' && pdfPages > 0 ? `${pdfPages} ${pdfPages === 1 ? 'Page' : 'Pages'}` : 'Encrypted'}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {canSearch && (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => { setSearchVisible(!searchVisible); if (searchVisible) setSearchText(''); }}
                  style={[styles.topBtn, { backgroundColor: searchVisible ? primaryColor + '20' : (isDark ? '#1E293B' : '#F1F5F9') }]}
                >
                  <Feather name="search" size={17} color={searchVisible ? primaryColor : (isDark ? '#F8FAFC' : '#0F172A')} />
                </TouchableOpacity>
              )}
              <TouchableOpacity activeOpacity={0.7} onPress={() => onShare?.(file)} style={[styles.topBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                <Feather name="share-2" size={17} color={isDark ? '#F8FAFC' : '#0F172A'} />
              </TouchableOpacity>
              {!isBackup && (
                <TouchableOpacity activeOpacity={0.7} onPress={() => onOpenExternal?.(file)} style={[styles.topBtn, { backgroundColor: primaryColor }]}>
                  <Feather name="external-link" size={17} color="#FFFFFF" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* IN-FILE SEARCH BAR */}
          {canSearch && searchVisible && (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', gap: 10 }}>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', height: 38, borderRadius: 12, paddingHorizontal: 12, backgroundColor: isDark ? '#020617' : '#F1F5F9', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                <Feather name="search" size={15} color="#94A3B8" style={{ marginRight: 8 }} />
                <TextInput
                  style={{ flex: 1, fontSize: 13.5, fontWeight: '600', color: isDark ? '#F8FAFC' : '#0F172A' }}
                  placeholder="Find in document..."
                  placeholderTextColor="#94A3B8"
                  value={searchText}
                  onChangeText={setSearchText}
                  autoFocus
                />
                {searchText.length > 0 && (
                  <TouchableOpacity onPress={() => setSearchText('')}>
                    <Feather name="x-circle" size={15} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {/* LOADING */}
          {mode === 'loading' && (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
              <ActivityIndicator size="large" color={primaryColor} />
              <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 13.5, fontWeight: '700', marginTop: 14 }}>{statusMsg}</Text>
            </View>
          )}

          {/* 1. INTERACTIVE PDF READER */}
          {mode === 'pdf' && WebViewComponent && pdfViewerUri !== '' && (
            <View style={{ flex: 1 }}>
              <WebViewComponent
                ref={webViewRef}
                originWhitelist={['*']}
                source={{ uri: pdfViewerUri }}
                allowingReadAccessToURL={FileSystem.documentDirectory}
                onMessage={handleWebViewMessage}
                onRenderProcessGone={() => {
                  setFallbackNote('Preview restarted to save memory. Tap Open Externally or reopen.');
                  setMode('document');
                }}
                onError={() => {
                  setFallbackNote('Could not load PDF preview. Tap Open Externally.');
                  setMode('document');
                }}
                javaScriptEnabled
                domStorageEnabled
                allowFileAccess
                allowFileAccessFromFileURLs
                allowUniversalAccessFromFileURLs
                mixedContentMode="always"
                style={{ flex: 1, backgroundColor: isDark ? '#020617' : '#F1F5F9' }}
              />

              {/* Floating Premium PDF Zoom & Page Control Dock */}
              {pdfPages > 0 && (
                <View style={[styles.pdfDock, { bottom: Math.max(insets.bottom + 14, 20), backgroundColor: isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TouchableOpacity onPress={() => jumpPdfPage(pdfCurrentPage - 1)} disabled={pdfCurrentPage <= 1} style={[styles.dockBtn, { opacity: pdfCurrentPage <= 1 ? 0.35 : 1, backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                      <Feather name="chevron-up" size={16} color={isDark ? '#F8FAFC' : '#0F172A'} />
                    </TouchableOpacity>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: isDark ? '#F8FAFC' : '#0F172A', minWidth: 44, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
                      {pdfCurrentPage}/{pdfPages}
                    </Text>
                    <TouchableOpacity onPress={() => jumpPdfPage(pdfCurrentPage + 1)} disabled={pdfCurrentPage >= pdfPages} style={[styles.dockBtn, { opacity: pdfCurrentPage >= pdfPages ? 0.35 : 1, backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                      <Feather name="chevron-down" size={16} color={isDark ? '#F8FAFC' : '#0F172A'} />
                    </TouchableOpacity>
                  </View>

                  <View style={{ width: 1, height: 22, backgroundColor: isDark ? '#334155' : '#E2E8F0' }} />

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TouchableOpacity onPress={() => setPdfScale((pdfZoom / 100) - 0.25)} style={[styles.dockBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                      <Feather name="zoom-out" size={15} color={isDark ? '#F8FAFC' : '#0F172A'} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setPdfScale(1.0)} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: primaryColor + '18' }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '900', color: primaryColor, fontVariant: ['tabular-nums'] }}>{pdfZoom}%</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setPdfScale((pdfZoom / 100) + 0.25)} style={[styles.dockBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                      <Feather name="zoom-in" size={15} color={isDark ? '#F8FAFC' : '#0F172A'} />
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Password-Protected PDF Unlock Modal (e-Aadhaar, Bank Statements) */}
              <Modal visible={pdfPasswordModal.visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
                <View style={styles.pwdOverlay}>
                  <View style={[styles.pwdCard, { backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                    <View style={{ width: 56, height: 56, borderRadius: 20, backgroundColor: primaryColor + '18', justifyContent: 'center', alignItems: 'center', marginBottom: 14 }}>
                      <Feather name="lock" size={26} color={primaryColor} />
                    </View>
                    <Text style={{ fontSize: 18, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', marginBottom: 6 }}>Protected PDF</Text>
                    <Text style={{ fontSize: 13, color: pdfPasswordModal.wrong ? '#EF4444' : (isDark ? '#94A3B8' : '#64748B'), textAlign: 'center', marginBottom: 18, fontWeight: '600' }}>
                      {pdfPasswordModal.wrong ? 'Incorrect password. Please try again.' : 'Enter the PDF password to decrypt and view.'}
                    </Text>
                    <TextInput
                      style={[styles.pwdInput, { backgroundColor: isDark ? '#020617' : '#F8FAFC', borderColor: pdfPasswordModal.wrong ? '#EF4444' : (isDark ? '#1E293B' : '#E2E8F0'), color: isDark ? '#F8FAFC' : '#0F172A' }]}
                      placeholder="Enter PDF password..."
                      placeholderTextColor="#94A3B8"
                      secureTextEntry
                      value={pdfPasswordInput}
                      onChangeText={setPdfPasswordInput}
                      returnKeyType="done"
                      onSubmitEditing={submitPdfPassword}
                      autoFocus
                    />
                    <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                      <TouchableOpacity onPress={onClose} style={[styles.pwdBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                        <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: '700' }}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={submitPdfPassword} style={[styles.pwdBtn, { backgroundColor: primaryColor }]}>
                        <Text style={{ color: '#FFF', fontWeight: '800' }}>Unlock PDF</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </Modal>
            </View>
          )}

          {/* 2. IMAGE ZOOM VIEWER */}
          {mode === 'image' && (
            <View style={{ flex: 1, backgroundColor: '#020617' }}>
              <PremiumZoomViewer uri={resolvedUri} onDismiss={onClose} />
            </View>
          )}

          {/* 3. WORD DOCX READER */}
          {mode === 'docx' && (
            <>
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingBottom: 32 }}>
                <View style={{ backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderRadius: 24, padding: 20, borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                  {(searchText.trim()
                    ? docxParas.filter(p => p.text.toLowerCase().includes(searchText.toLowerCase()))
                    : docxParas
                  ).map((p, idx) => (
                    <Text
                      key={idx}
                      selectable={false}
                      style={{
                        color: isDark ? '#E2E8F0' : '#0F172A',
                        fontSize: p.isHeading ? fontSize + 3 : fontSize,
                        fontWeight: p.isHeading ? '800' : '500',
                        lineHeight: Math.round((p.isHeading ? fontSize + 3 : fontSize) * 1.6),
                        marginBottom: p.isHeading ? 10 : 12
                      }}
                    >
                      {p.text}
                    </Text>
                  ))}
                  {docxParas.length === 0 && (
                    <Text style={{ color: '#94A3B8', textAlign: 'center', fontWeight: '700' }}>No readable text found in document.</Text>
                  )}
                </View>
              </ScrollView>
              <View style={[styles.toolbar, { paddingBottom: Math.max(insets.bottom + 10, 16), backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity onPress={() => setFontSize(s => Math.max(11, s - 2))} style={[styles.pillBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 12, fontWeight: '800' }}>A-</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setFontSize(s => Math.min(24, s + 2))} style={[styles.pillBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                    <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 12, fontWeight: '800' }}>A+</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={handleCopyText} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: primaryColor }}>
                  <Feather name="copy" size={14} color="#FFF" style={{ marginRight: 6 }} />
                  <Text style={{ color: '#FFF', fontSize: 12.5, fontWeight: '800' }}>Copy Text</Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {/* 4. EXCEL / CSV INTERACTIVE TABLE VIEWER */}
          {mode === 'sheet' && (
            <View style={{ flex: 1 }}>
              {sheetData.names.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 48, borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0', backgroundColor: isDark ? '#0F172A' : '#FFFFFF' }} contentContainerStyle={{ paddingHorizontal: 14, alignItems: 'center', gap: 8 }}>
                  {sheetData.names.map(name => (
                    <TouchableOpacity key={name} onPress={() => switchSheet(name)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 100, backgroundColor: sheetData.active === name ? primaryColor : (isDark ? '#1E293B' : '#F1F5F9') }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: sheetData.active === name ? '#FFF' : (isDark ? '#94A3B8' : '#64748B') }}>{name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: Math.max(insets.bottom + 24, 30) }}>
                <ScrollView horizontal showsHorizontalScrollIndicator>
                  <View style={{ borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                    {sheetData.rows.slice(0, 200).map((row, rIdx) => (
                      <View key={rIdx} style={{ flexDirection: 'row', backgroundColor: rIdx === 0 ? (primaryColor + '18') : (rIdx % 2 === 0 ? (isDark ? '#0F172A' : '#FFFFFF') : (isDark ? '#162032' : '#F8FAFC')), borderBottomWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                        <View style={{ width: 38, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#94A3B8' }}>{rIdx === 0 ? '#' : rIdx}</Text>
                        </View>
                        {(Array.isArray(row) ? row : []).slice(0, 20).map((cell, cIdx) => (
                          <View key={cIdx} style={{ width: 130, paddingHorizontal: 10, paddingVertical: 10, borderRightWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                            <Text selectable={false} numberOfLines={2} style={{ fontSize: fontSize - 1, fontWeight: rIdx === 0 ? '800' : '600', color: rIdx === 0 ? primaryColor : (isDark ? '#E2E8F0' : '#0F172A') }}>
                              {String(cell ?? '')}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                </ScrollView>
              </ScrollView>
            </View>
          )}

          {/* 5. POWERPOINT SLIDES VIEWER */}
          {mode === 'pptx' && (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: Math.max(insets.bottom + 24, 30) }}>
              {slides.map(slide => (
                <View key={slide.index} style={{ backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderRadius: 22, padding: 20, borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                  <View style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: primaryColor + '18', marginBottom: 12 }}>
                    <Text style={{ fontSize: 11, fontWeight: '900', color: primaryColor }}>SLIDE {slide.index}</Text>
                  </View>
                  {slide.lines.length > 0 ? slide.lines.map((line, i) => (
                    <Text key={i} selectable={false} style={{ color: isDark ? '#E2E8F0' : '#0F172A', fontSize: i === 0 ? 17 : 14, fontWeight: i === 0 ? '800' : '500', lineHeight: 22, marginBottom: 6 }}>
                      {line}
                    </Text>
                  )) : (
                    <Text style={{ color: '#94A3B8', fontSize: 13, fontStyle: 'italic' }}>Visual / image slide</Text>
                  )}
                </View>
              ))}
            </ScrollView>
          )}

          {/* 6. ZIP ARCHIVE EXPLORER */}
          {mode === 'zip' && (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: Math.max(insets.bottom + 24, 30) }}>
              <Text style={{ color: isDark ? '#94A3B8' : '#64748B', fontSize: 12.5, fontWeight: '800', marginBottom: 4 }}>
                {zipEntries.length} {zipEntries.length === 1 ? 'FILE' : 'FILES'} INSIDE ARCHIVE
              </Text>
              {zipEntries.map((item, idx) => (
                <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderRadius: 16, backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10 }}>
                    <Feather name="file" size={16} color={primaryColor} style={{ marginRight: 10 }} />
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 13.5, fontWeight: '700', color: isDark ? '#F8FAFC' : '#0F172A' }}>{item.name}</Text>
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#94A3B8' }}>{formatBytes(item.size)}</Text>
                </View>
              ))}
            </ScrollView>
          )}

          {/* 7. CODE / TEXT READER */}
          {mode === 'text' && (() => {
            const allLines = String(textContent || '').split('\n');
            const q = searchText.trim().toLowerCase();
            const visibleLines = q
              ? allLines.map((t, i) => ({ t, num: i + 1 })).filter(x => x.t.toLowerCase().includes(q))
              : allLines.map((t, i) => ({ t, num: i + 1 }));
            return (
              <>
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingBottom: 24 }}>
                  <ScrollView horizontal={!wordWrap} showsHorizontalScrollIndicator={false}>
                    <View style={{ minWidth: '100%' }}>
                      {visibleLines.slice(0, 800).map((row) => (
                        <View key={row.num} style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 2 }}>
                          {showLineNumbers && (
                            <Text style={{ width: 38, fontSize: Math.max(10, fontSize - 2), color: isDark ? '#475569' : '#94A3B8', fontFamily: 'JetBrainsMono_400Regular', textAlign: 'right', paddingRight: 10 }}>
                              {row.num}
                            </Text>
                          )}
                          <Text selectable={false} style={{ flex: wordWrap ? 1 : 0, color: isDark ? '#E2E8F0' : '#0F172A', fontSize, lineHeight: Math.round(fontSize * 1.55), fontFamily: 'JetBrainsMono_400Regular' }}>
                            {row.t || ' '}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                </ScrollView>
                <View style={[styles.toolbar, { paddingBottom: Math.max(insets.bottom + 10, 16), backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity onPress={() => setFontSize(s => Math.max(11, s - 2))} style={[styles.pillBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                      <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 12, fontWeight: '800' }}>A-</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setFontSize(s => Math.min(22, s + 2))} style={[styles.pillBtn, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
                      <Text style={{ color: isDark ? '#F8FAFC' : '#0F172A', fontSize: 12, fontWeight: '800' }}>A+</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setShowLineNumbers(v => !v)} style={[styles.pillBtn, { backgroundColor: showLineNumbers ? primaryColor + '20' : (isDark ? '#1E293B' : '#F1F5F9') }]}>
                      <Text style={{ color: showLineNumbers ? primaryColor : '#94A3B8', fontSize: 12, fontWeight: '800' }}>#</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setWordWrap(v => !v)} style={[styles.pillBtn, { backgroundColor: wordWrap ? primaryColor + '20' : (isDark ? '#1E293B' : '#F1F5F9') }]}>
                      <Text style={{ color: wordWrap ? primaryColor : '#94A3B8', fontSize: 11.5, fontWeight: '800' }}>Wrap</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={handleCopyText} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: primaryColor }}>
                    <Feather name="copy" size={14} color="#FFF" style={{ marginRight: 6 }} />
                    <Text style={{ color: '#FFF', fontSize: 12.5, fontWeight: '800' }}>Copy</Text>
                  </TouchableOpacity>
                </View>
              </>
            );
          })()}

          {/* 8. PREMIUM VAULT CARD (SLBACKUP OR FALLBACK) */}
          {mode === 'document' && (
            <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, paddingBottom: Math.max(insets.bottom + 24, 32) }}>
              <View style={{ alignItems: 'center', backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderRadius: 28, padding: 26, borderWidth: 1, borderColor: isBackup ? (iconMeta?.border || '#F59E0B') : (isDark ? '#1E293B' : '#E2E8F0') }}>
                <View style={{ width: 84, height: 84, borderRadius: 28, backgroundColor: iconMeta?.bg || (primaryColor + '18'), borderWidth: 1, borderColor: iconMeta?.border || 'transparent', justifyContent: 'center', alignItems: 'center', marginBottom: 18 }}>
                  <Feather name={iconMeta?.icon || 'file'} size={36} color={iconMeta?.color || primaryColor} />
                </View>
                <Text style={{ fontSize: 19, fontWeight: '900', color: isDark ? '#F8FAFC' : '#0F172A', textAlign: 'center', paddingHorizontal: 10, lineHeight: 26 }}>
                  {`${file.name || ''}\u00A0`}
                </Text>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginBottom: 20 }}>
                  <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: iconMeta?.bg || (primaryColor + '18') }}>
                    <Text style={{ fontSize: 11, fontWeight: '900', color: iconMeta?.color || primaryColor }}>{iconMeta?.badge || ext.toUpperCase()}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: 'rgba(16, 185, 129, 0.14)' }}>
                    <Feather name="shield" size={11} color="#10B981" style={{ marginRight: 4 }} />
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#10B981' }}>AES-256 Vault</Text>
                  </View>
                </View>

                <View style={{ width: '100%', backgroundColor: isDark ? '#020617' : '#F8FAFC', borderRadius: 18, padding: 16, gap: 12, marginBottom: 18, borderWidth: 1, borderColor: isDark ? '#1E293B' : '#E2E8F0' }}>
                  <View style={styles.metaRow}><Text style={styles.metaKey}>File Size</Text><Text style={[styles.metaVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{formatBytes(file.size)}</Text></View>
                  <View style={styles.metaRow}><Text style={styles.metaKey}>Added On</Text><Text style={[styles.metaVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{formatDate(file.created_at)}</Text></View>
                  <View style={styles.metaRow}><Text style={styles.metaKey}>Folder</Text><Text style={[styles.metaVal, { color: isDark ? '#F8FAFC' : '#0F172A' }]}>{folderName || 'All Files'}</Text></View>
                </View>

                {(isBackup || fallbackNote !== '') && (
                  <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 16, backgroundColor: isBackup ? (isDark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB') : (isDark ? '#1E293B' : '#F1F5F9'), borderWidth: 1, borderColor: isBackup ? 'rgba(245, 158, 11, 0.35)' : (isDark ? '#334155' : '#E2E8F0'), marginBottom: 20 }}>
                    <Feather name={isBackup ? 'shield' : 'info'} size={17} color={isBackup ? '#F59E0B' : primaryColor} style={{ marginRight: 10 }} />
                    <Text style={{ flex: 1, fontSize: 12.5, fontWeight: '600', color: isDark ? '#E2E8F0' : '#334155', lineHeight: 18 }}>
                      {isBackup ? 'SafeLocker encrypted backup archive. To restore this file, go to Settings → Backup & Restore.' : fallbackNote}
                    </Text>
                  </View>
                )}

                <View style={{ width: '100%', gap: 10 }}>
                  {!isBackup && (
                    <TouchableOpacity activeOpacity={0.85} onPress={() => onOpenExternal?.(file)} style={[styles.actionBtn, { backgroundColor: primaryColor }]}>
                      <Feather name="external-link" size={18} color="#FFF" />
                      <Text style={{ color: '#FFF', fontSize: 15, fontWeight: '800' }}>Open in Viewer App</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity activeOpacity={0.8} onPress={() => onShare?.(file)} style={[styles.actionBtn, { backgroundColor: isBackup ? primaryColor : (isDark ? '#1E293B' : '#F1F5F9') }]}>
                    <Feather name="share-2" size={17} color={isBackup ? '#FFF' : (isDark ? '#F8FAFC' : '#0F172A')} />
                    <Text style={{ color: isBackup ? '#FFF' : (isDark ? '#F8FAFC' : '#0F172A'), fontSize: 15, fontWeight: '800' }}>Share File</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1 },
  topBtn: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1 },
  pillBtn: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  pdfDock: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 100, borderWidth: 1, elevation: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.2, shadowRadius: 16 },
  dockBtn: { width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  pwdOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  pwdCard: { width: '100%', maxWidth: 340, borderRadius: 28, padding: 24, alignItems: 'center', borderWidth: 1 },
  pwdInput: { width: '100%', height: 52, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, fontSize: 15, fontWeight: '700', marginBottom: 16 },
  pwdBtn: { flex: 1, height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  metaKey: { fontSize: 13, fontWeight: '600', color: '#94A3B8' },
  metaVal: { fontSize: 13.5, fontWeight: '700', flexShrink: 1, textAlign: 'right', paddingHorizontal: 6 },
  actionBtn: { height: 52, borderRadius: 16, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }
});
