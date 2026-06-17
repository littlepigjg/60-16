(async function () {
  const mode = sessionStorage.getItem('mode');
  const savedName = sessionStorage.getItem('userName') || '';
  const savedRoomCode = sessionStorage.getItem('roomCode');

  if (!mode || (mode === 'viewer' && !savedRoomCode)) {
    location.href = '/';
    return;
  }

  const $ = Utils.$;
  const $$ = Utils.$$;

  const roleTag = $('#roleTag');
  const connStatus = $('#connStatus');
  const roomBadge = $('#roomBadge');
  const roomCodeText = $('#roomCodeText');
  const waitTitle = $('#waitTitle');
  const waitSubtitle = $('#waitSubtitle');
  const waitingScreen = $('#waitingScreen');
  const videoPlayer = $('#videoPlayer');
  const annotCanvas = $('#annotCanvas');
  const partList = $('#partList');
  const partCount = $('#partCount');
  const audioBtn = $('#audioBtn');
  const leaveBtn = $('#leaveBtn');
  const activeLayerSelect = $('#activeLayerSelect');
  const layerList = $('#layerList');
  const addLayerBtn = $('#addLayerBtn');

  roleTag.textContent = mode === 'host' ? '主持人' : '观看者';
  roleTag.className = 'role-tag ' + (mode === 'host' ? 'host' : 'viewer');

  const signaling = new SignalingClient();
  let webrtc = null;
  let annotation = null;
  let roomInfo = null;

  const userName = savedName || (mode === 'host' ? '主持人' : '观众') + Math.floor(Math.random() * 1000);

  try {
    await signaling.connect();
    signaling.setName(userName);
    connStatus.style.background = '#10b981';
    connStatus.textContent = '已连接';
  } catch (e) {
    connStatus.style.background = '#dc2626';
    connStatus.textContent = '连接失败';
    UI.toast('信令服务器连接失败');
    return;
  }

  annotation = new AnnotationManager(annotCanvas, signaling);
  setupAnnotationTools(annotation);
  setupLayerManagement(annotation);

  webrtc = new WebRTCManager(signaling, signaling.clientId);
  webrtc.onStreamAdded = (peerId, stream) => {
    if (mode === 'viewer') {
      videoPlayer.srcObject = stream;
      waitingScreen.style.display = 'none';
      scheduleResize();
    }
  };
  webrtc.onStreamRemoved = (peerId) => {
    if (mode === 'viewer' && videoPlayer.srcObject) {
      const tracks = videoPlayer.srcObject.getVideoTracks();
      if (!tracks.length || tracks[0].readyState === 'ended') {
        videoPlayer.srcObject = null;
      }
    }
  };
  webrtc.emitStreamEnded = () => {
    if (mode === 'host') {
      UI.toast('屏幕共享已停止，正在重新请求...');
      location.reload();
    }
  };

  roomBadge.addEventListener('click', () => {
    if (signaling.roomCode) {
      UI.copyText(signaling.roomCode);
    }
  });

  audioBtn.addEventListener('click', async () => {
    const enabled = await webrtc.toggleAudio();
    audioBtn.classList.toggle('active', enabled);
    audioBtn.querySelector('span').textContent = enabled ? '麦克风开' : '麦克风';
    UI.toast(enabled ? '麦克风已开启' : '麦克风已关闭');
  });

  leaveBtn.addEventListener('click', () => {
    if (confirm('确定要离开房间吗？')) {
      cleanup();
      location.href = '/';
    }
  });

  signaling.on('room-created', (msg) => {
    signaling.roomCode = msg.roomCode;
    roomCodeText.textContent = msg.roomCode;
    if (msg.layers) {
      annotation.loadInitialLayers(msg.layers, msg.activeLayerId);
    }
    UI.toast('房间创建成功，房间码: ' + msg.roomCode);
  });

  signaling.on('room-joined', (msg) => {
    signaling.roomCode = msg.roomCode;
    roomCodeText.textContent = msg.roomCode;
    if (msg.annotations && msg.annotations.length) {
      annotation.loadInitial(msg.annotations);
    }
    if (msg.layers) {
      annotation.loadInitialLayers(msg.layers, msg.activeLayerId);
    }
    UI.toast('已加入房间');
    setTimeout(() => {
      signaling.requestOffer(msg.hostId);
    }, 400);
  });

  signaling.on('room-info', (msg) => {
    roomInfo = msg.info;
    renderParticipants(msg.info);
  });

  signaling.on('peer-joined', (msg) => {
    UI.toast(`${msg.name} 加入了房间`);
    if (mode === 'host') {
      setTimeout(() => webrtc.initiateConnection(msg.peerId), 300);
    }
  });

  signaling.on('peer-left', (msg) => {
    webrtc.removePeer(msg.peerId);
  });

  signaling.on('room-destroyed', () => {
    UI.toast('主持人已结束共享，房间已关闭');
    setTimeout(() => {
      cleanup();
      location.href = '/';
    }, 1500);
  });

  signaling.on('error', (msg) => {
    UI.toast(msg.message || '错误');
    if (msg.message === '房间不存在') {
      setTimeout(() => { location.href = '/'; }, 1500);
    }
  });

  signaling.on('signal', async (msg) => {
    const data = msg.data;
    if (data.type === 'offer') {
      await webrtc.handleOffer(msg.from, data.sdp);
    } else if (data.type === 'answer') {
      await webrtc.handleAnswer(msg.from, data.sdp);
    }
  });

  signaling.on('ice-candidate', (msg) => {
    webrtc.handleIceCandidate(msg.from, msg.candidate);
  });

  signaling.on('request-offer', (msg) => {
    if (mode === 'host') {
      webrtc.initiateConnection(msg.from);
    }
  });

  signaling.on('annotation', (msg) => {
    annotation.receiveAnnotation(msg.annotation);
  });

  signaling.on('clear-annotations', () => {
    annotation.annotations = [];
    annotation.render();
    UI.toast('标注已被清空');
  });

  signaling.on('layer-added', (msg) => {
    annotation._addLayerLocal(msg.layer);
    UI.toast(`已创建图层: ${msg.layer.name}`);
  });

  signaling.on('layer-updated', (msg) => {
    annotation._updateLayerLocal(msg.layerId, msg.updates);
    if (msg.updates.name) {
      UI.toast(`图层已重命名为: ${msg.updates.name}`);
    }
  });

  signaling.on('layer-deleted', (msg) => {
    annotation._deleteLayerLocal(msg.layerId, msg.newActiveLayerId);
    UI.toast('图层已删除');
  });

  signaling.on('active-layer-changed', (msg) => {
    annotation._setActiveLayerLocal(msg.layerId);
  });

  signaling.on('layers-reordered', (msg) => {
    annotation._reorderLayersLocal(msg.layers);
  });

  signaling.on('layer-annotations-cleared', (msg) => {
    annotation._clearLayerAnnotationsLocal(msg.layerId);
    UI.toast('该图层标注已清空');
  });

  signaling.on('disconnected', () => {
    connStatus.style.background = '#dc2626';
    connStatus.textContent = '已断开';
    UI.toast('与服务器连接断开');
  });

  function renderParticipants(info) {
    if (!info) return;
    partCount.textContent = info.clients.length;
    UI.renderParticipantList(partList, info.clients, signaling.clientId);
  }

  function setupAnnotationTools(ann) {
    $$('.tool-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('.tool-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        ann.setTool(btn.dataset.tool);
      });
    });
    $$('.color-swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        $$('.color-swatch').forEach((s) => s.classList.remove('active'));
        sw.classList.add('active');
        ann.setColor(sw.dataset.color);
      });
    });
    const strokeSlider = $('#strokeSlider');
    const strokeValue = $('#strokeValue');
    strokeSlider.addEventListener('input', () => {
      const v = parseInt(strokeSlider.value, 10);
      strokeValue.textContent = v;
      ann.setStroke(v);
    });
    $('#undoBtn').addEventListener('click', () => ann.undo());
    $('#clearBtn').addEventListener('click', () => {
      if (confirm('确定清空所有标注吗？')) ann.clearAll();
    });
  }

  function setupLayerManagement(ann) {
    addLayerBtn.addEventListener('click', () => {
      const name = prompt('请输入新图层名称:', '图层 ' + (ann.layers.length + 1));
      if (name !== null) {
        ann.addLayer(name.trim() || undefined);
      }
    });

    activeLayerSelect.addEventListener('change', (e) => {
      const layerId = e.target.value;
      if (layerId && layerId !== ann.activeLayerId) {
        ann.setActiveLayer(layerId);
      }
    });

    ann.onLayersChanged = (layers) => {
      renderLayerList(layers, ann);
      renderLayerSelect(layers, ann.activeLayerId);
    };

    ann.onActiveLayerChanged = (activeLayerId) => {
      renderLayerSelect(ann.layers, activeLayerId);
      updateLayerListActiveState(activeLayerId);
    };
  }

  function renderLayerSelect(layers, activeLayerId) {
    activeLayerSelect.innerHTML = '';
    const sorted = [...layers].sort((a, b) => (a.order || 0) - (b.order || 0));
    sorted.forEach(layer => {
      const option = document.createElement('option');
      option.value = layer.id;
      option.textContent = layer.name;
      if (layer.id === activeLayerId) {
        option.selected = true;
      }
      activeLayerSelect.appendChild(option);
    });
  }

  function renderLayerList(layers, ann) {
    layerList.innerHTML = '';
    const sorted = [...layers].sort((a, b) => (b.order || 0) - (a.order || 0));
    const totalLayers = layers.length;

    sorted.forEach((layer, displayIndex) => {
      const actualIndex = layer.order || 0;
      const li = document.createElement('li');
      li.className = 'layer-item' + (layer.id === ann.activeLayerId ? ' active' : '') + (!layer.visible ? ' inactive' : '');
      li.dataset.layerId = layer.id;

      const header = document.createElement('div');
      header.className = 'layer-item-header';

      const orderIndicator = document.createElement('span');
      orderIndicator.className = 'layer-order-indicator';
      orderIndicator.textContent = totalLayers - actualIndex;
      orderIndicator.title = `图层顺序: ${totalLayers - actualIndex}`;
      header.appendChild(orderIndicator);

      const visBtn = document.createElement('button');
      visBtn.className = 'layer-visibility-btn';
      visBtn.title = layer.visible ? '点击隐藏' : '点击显示';
      visBtn.innerHTML = layer.visible
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
      visBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ann.toggleLayerVisibility(layer.id);
      });
      header.appendChild(visBtn);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'layer-name';
      nameSpan.textContent = layer.name;
      nameSpan.title = '点击重命名 / 双击设为当前图层';
      nameSpan.addEventListener('click', (e) => {
        e.stopPropagation();
        startRenameLayer(li, layer, ann);
      });
      nameSpan.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (layer.id !== ann.activeLayerId) {
          ann.setActiveLayer(layer.id);
        }
      });
      header.appendChild(nameSpan);

      li.appendChild(header);

      const actions = document.createElement('div');
      actions.className = 'layer-item-actions';

      const upBtn = document.createElement('button');
      upBtn.className = 'layer-action-btn';
      upBtn.title = '上移一层';
      upBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="18 15 12 9 6 15"/></svg>';
      upBtn.disabled = actualIndex >= totalLayers - 1;
      upBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ann.moveLayerUp(layer.id);
      });
      actions.appendChild(upBtn);

      const downBtn = document.createElement('button');
      downBtn.className = 'layer-action-btn';
      downBtn.title = '下移一层';
      downBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>';
      downBtn.disabled = actualIndex <= 0;
      downBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ann.moveLayerDown(layer.id);
      });
      actions.appendChild(downBtn);

      const clearBtn = document.createElement('button');
      clearBtn.className = 'layer-action-btn';
      clearBtn.title = '清空此图层标注';
      clearBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>';
      clearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`确定清空图层 "${layer.name}" 中的所有标注吗？`)) {
          ann.clearLayerAnnotations(layer.id);
        }
      });
      actions.appendChild(clearBtn);

      const delBtn = document.createElement('button');
      delBtn.className = 'layer-action-btn danger';
      delBtn.title = '删除此图层';
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';
      delBtn.disabled = totalLayers <= 1;
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (totalLayers <= 1) {
          UI.toast('至少需要保留一个图层');
          return;
        }
        if (confirm(`确定删除图层 "${layer.name}" 吗？该图层中的所有标注也会被删除。`)) {
          ann.deleteLayer(layer.id);
        }
      });
      actions.appendChild(delBtn);

      li.appendChild(actions);

      li.addEventListener('click', () => {
        if (layer.id !== ann.activeLayerId) {
          ann.setActiveLayer(layer.id);
        }
      });

      layerList.appendChild(li);
    });
  }

  function updateLayerListActiveState(activeLayerId) {
    const items = layerList.querySelectorAll('.layer-item');
    items.forEach(item => {
      const layerId = item.dataset.layerId;
      item.classList.toggle('active', layerId === activeLayerId);
    });
  }

  function startRenameLayer(li, layer, ann) {
    const nameSpan = li.querySelector('.layer-name');
    if (!nameSpan || nameSpan.classList.contains('renaming')) return;

    nameSpan.classList.add('renaming');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'layer-name-input';
    input.value = layer.name;
    input.maxLength = 30;

    nameSpan.replaceWith(input);
    input.focus();
    input.select();

    const finishRename = (save) => {
      const newName = save ? input.value.trim() : layer.name;
      const finalName = newName || layer.name;
      if (save && finalName !== layer.name) {
        ann.renameLayer(layer.id, finalName);
      }
      input.replaceWith(nameSpan);
      nameSpan.classList.remove('renaming');
    };

    input.addEventListener('blur', () => finishRename(true));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finishRename(false);
      }
    });
  }

  const scheduleResize = Utils.debounce(() => {
    annotation._setupCanvas();
  }, 100);

  videoPlayer.addEventListener('loadedmetadata', scheduleResize);

  function cleanup() {
    try { signaling.leaveRoom(); } catch (e) { /* ignore */ }
    try { webrtc.destroy(); } catch (e) { /* ignore */ }
  }
  window.addEventListener('beforeunload', cleanup);

  if (mode === 'host') {
    waitTitle.textContent = '正在请求屏幕共享权限...';
    waitSubtitle.textContent = '请选择要共享的窗口或屏幕';
    try {
      const stream = await webrtc.acquireDisplay();
      videoPlayer.srcObject = stream;
      waitingScreen.style.display = 'none';
      signaling.createRoom();
      scheduleResize();
    } catch (e) {
      waitTitle.textContent = '屏幕共享未授权';
      waitSubtitle.textContent = '请刷新页面并授权屏幕捕获';
      connStatus.style.background = '#dc2626';
      connStatus.textContent = '未授权';
      UI.toast('需要授权屏幕捕获才能继续');
    }
  } else {
    waitTitle.textContent = '等待主持人开始共享...';
    waitSubtitle.textContent = '房间码: ' + savedRoomCode;
    signaling.joinRoom(savedRoomCode);
  }
})();
