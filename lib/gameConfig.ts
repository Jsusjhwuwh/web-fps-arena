export interface WallBox {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  kind: 'border' | 'pillar' | 'crate' | 'cover';
}

export interface ItemPad {
  id: string;
  x: number;
  z: number;
}

export type ItemType = 'heal' | 'shield' | 'speed';

export const GAME_CONFIG = {
  MAX_PLAYERS: 4,
  MATCH_DURATION: 210, // 3 phút 30 giây (đảm bảo ván đấu luôn dưới 5 phút)
  TARGET_KILLS: 10,    // Chạm 10 mạng trước sẽ thắng ngay
  MAP_SIZE: 40,        // Đấu trường 40m x 40m
  PLAYER_HEIGHT: 1.7,
  PLAYER_RADIUS: 0.45,
  MOVE_SPEED: 7.5,
  JUMP_FORCE: 7.4,
  GRAVITY: 20,
  MAX_HP: 100,
  MAX_SHIELD: 50,
  RESPAWN_TIME: 3,     // 3 giây hồi sinh
  WEAPON: {
    DAMAGE: 20,
    HEADSHOT_MULTIPLIER: 1.5, // Bắn trúng đầu gây 30 sát thương
    MAG_SIZE: 30,
    FIRE_RATE: 0.125,         // 8 viên/giây
    RELOAD_TIME: 1.4,
    RANGE: 60,
  },
  ITEM_RESPAWN_TIME: 15,      // 15 giây làm mới vật phẩm
};

// 4 góc hồi sinh đối xứng
export const SPAWN_POINTS = [
  { x: -16, z: -16 },
  { x: 16, z: -16 },
  { x: -16, z: 16 },
  { x: 16, z: 16 },
];

// 4 bệ vật phẩm ngẫu nhiên tạo điểm nóng giao tranh
export const ITEM_PADS: ItemPad[] = [
  { id: 'pad_center', x: 0, z: 0 },
  { id: 'pad_north', x: 0, z: -11 },
  { id: 'pad_south', x: 0, z: 11 },
  { id: 'pad_east', x: 11, z: 0 },
];

// Bố cục vật cản trong đấu trường
export const MAP_WALLS: WallBox[] = [
  // 4 tường bao quanh map
  { x: 0, y: 2.5, z: -20.5, w: 42, h: 5, d: 1, kind: 'border' },
  { x: 0, y: 2.5, z: 20.5, w: 42, h: 5, d: 1, kind: 'border' },
  { x: -20.5, y: 2.5, z: 0, w: 1, h: 5, d: 40, kind: 'border' },
  { x: 20.5, y: 2.5, z: 0, w: 1, h: 5, d: 40, kind: 'border' },

  // 4 trụ lớn quanh khu trung tâm
  { x: -4.8, y: 1.6, z: -4.8, w: 2.2, h: 3.2, d: 2.2, kind: 'pillar' },
  { x: 4.8, y: 1.6, z: -4.8, w: 2.2, h: 3.2, d: 2.2, kind: 'pillar' },
  { x: -4.8, y: 1.6, z: 4.8, w: 2.2, h: 3.2, d: 2.2, kind: 'pillar' },
  { x: 4.8, y: 1.6, z: 4.8, w: 2.2, h: 3.2, d: 2.2, kind: 'pillar' },

  // Thùng gỗ thấp (ngang ngực) để nấp bắn
  { x: -11, y: 0.75, z: 0, w: 2.4, h: 1.5, d: 1.4, kind: 'crate' },
  { x: 11, y: 0.75, z: -3.5, w: 2.2, h: 1.5, d: 1.4, kind: 'crate' },
  { x: 0, y: 0.75, z: -7.5, w: 2.6, h: 1.5, d: 1.2, kind: 'crate' },
  { x: 0, y: 0.75, z: 7.5, w: 2.6, h: 1.5, d: 1.2, kind: 'crate' },

  // Tường chắn bảo vệ góc hồi sinh
  { x: -13, y: 1.4, z: -11, w: 4, h: 2.8, d: 1, kind: 'cover' },
  { x: 13, y: 1.4, z: -11, w: 4, h: 2.8, d: 1, kind: 'cover' },
  { x: -13, y: 1.4, z: 11, w: 4, h: 2.8, d: 1, kind: 'cover' },
  { x: 13, y: 1.4, z: 11, w: 4, h: 2.8, d: 1, kind: 'cover' },
];