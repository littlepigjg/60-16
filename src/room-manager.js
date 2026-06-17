const crypto = require('crypto');

class RoomManager {
  constructor() {
    this.rooms = new Map();
  }

  generateRoomCode() {
    return crypto.randomInt(100000, 999999).toString();
  }

  _getDefaultLayers() {
    return [
      {
        id: 'layer-default',
        name: '默认图层',
        visible: true,
        order: 0,
        createdAt: Date.now()
      }
    ];
  }

  createRoom() {
    let code;
    do {
      code = this.generateRoomCode();
    } while (this.rooms.has(code));

    this.rooms.set(code, {
      code,
      hostId: null,
      annotations: [],
      layers: this._getDefaultLayers(),
      activeLayerId: 'layer-default',
      createdAt: Date.now()
    });

    return this.rooms.get(code);
  }

  getRoom(code) {
    return this.rooms.get(code) || null;
  }

  hasRoom(code) {
    return this.rooms.has(code);
  }

  deleteRoom(code) {
    this.rooms.delete(code);
  }

  setHost(code, clientId) {
    const room = this.rooms.get(code);
    if (room) {
      room.hostId = clientId;
    }
  }

  addAnnotation(code, annotation) {
    const room = this.rooms.get(code);
    if (room) {
      if (!annotation.layerId) {
        annotation.layerId = room.activeLayerId || 'layer-default';
      }
      room.annotations.push(annotation);
      return annotation;
    }
    return null;
  }

  clearAnnotations(code) {
    const room = this.rooms.get(code);
    if (room) {
      room.annotations = [];
    }
  }

  deleteAnnotation(code, annotationId) {
    const room = this.rooms.get(code);
    if (room) {
      room.annotations = room.annotations.filter(a => a.id !== annotationId);
    }
  }

  getAnnotations(code) {
    const room = this.rooms.get(code);
    return room ? room.annotations : [];
  }

  addLayer(code, layer) {
    const room = this.rooms.get(code);
    if (room) {
      room.layers.push(layer);
      return layer;
    }
    return null;
  }

  updateLayer(code, layerId, updates) {
    const room = this.rooms.get(code);
    if (room) {
      const layer = room.layers.find(l => l.id === layerId);
      if (layer) {
        Object.assign(layer, updates);
        return layer;
      }
    }
    return null;
  }

  deleteLayer(code, layerId) {
    const room = this.rooms.get(code);
    if (room && room.layers.length > 1) {
      const layerIndex = room.layers.findIndex(l => l.id === layerId);
      if (layerIndex >= 0) {
        room.layers.splice(layerIndex, 1);
        room.annotations = room.annotations.filter(a => a.layerId !== layerId);
        if (room.activeLayerId === layerId) {
          room.activeLayerId = room.layers[0].id;
        }
        return true;
      }
    }
    return false;
  }

  getLayers(code) {
    const room = this.rooms.get(code);
    return room ? room.layers : [];
  }

  setActiveLayer(code, layerId) {
    const room = this.rooms.get(code);
    if (room) {
      const exists = room.layers.some(l => l.id === layerId);
      if (exists) {
        room.activeLayerId = layerId;
        return true;
      }
    }
    return false;
  }

  reorderLayers(code, layerOrder) {
    const room = this.rooms.get(code);
    if (room) {
      room.layers.sort((a, b) => {
        const ai = layerOrder.indexOf(a.id);
        const bi = layerOrder.indexOf(b.id);
        return ai - bi;
      });
      room.layers.forEach((layer, index) => {
        layer.order = index;
      });
      return room.layers;
    }
    return null;
  }

  clearLayerAnnotations(code, layerId) {
    const room = this.rooms.get(code);
    if (room) {
      room.annotations = room.annotations.filter(a => a.layerId !== layerId);
      return true;
    }
    return false;
  }
}

module.exports = RoomManager;
