/**
 * Clothed 3D human snowboarder presets featuring exclusively Michelle (`michelle.glb`,
 * 28,106 tris, 4 embedded PBR textures) with 4 stylish alpine colorways & bespoke snowboards.
 */

export interface RiderSkin {
  id: string;
  name: string;
  subtitle: string;
  glbUrl: string;
  bodyTint: string; // multiplies embedded PBR diffuse texture (#ffffff = authentic original colors!)
  visorTint: string;
  jacket: string;
  jacketAccent: string;
  shoulders: string;
  pants: string;
  boots: string;
  gloves: string;
  helmet: string;
  goggles: string;
  gogglesFrame: string;
  pack: string;
  packStrap: string;
  boardTop: string;
  boardStripe: string;
  boardBase: string;
  scarfEdge: string;
  scarfCore: string;
  scarfTip: string;
  swatch: [string, string, string];
  jacketRoughness: number;
  helmetRoughness: number;
}

export const RIDER_SKINS: RiderSkin[] = [
  {
    id: 'michelle-classic',
    name: 'Мишель · Классика',
    subtitle: 'Оригинальная куртка · Деним · Охра-доска',
    glbUrl: './assets/models/michelle.glb',
    bodyTint: '#ffffff',
    visorTint: '#39a7cc',
    jacket: '#2a4a5e',
    jacketAccent: '#d97a2c',
    shoulders: '#e9e4d7',
    pants: '#1d2b44',
    boots: '#181c24',
    gloves: '#18202c',
    helmet: '#223663',
    goggles: '#d97a2c',
    gogglesFrame: '#e9e4d7',
    pack: '#2a3444',
    packStrap: '#dd9b2f',
    boardTop: '#dd9b2f',
    boardStripe: '#184c4e',
    boardBase: '#141920',
    scarfEdge: '#f4efe6',
    scarfCore: '#1c3e52',
    scarfTip: '#d96b34',
    swatch: ['#e6e0d5', '#3a6b7c', '#dd9b2f'],
    jacketRoughness: 0.72,
    helmetRoughness: 0.26,
  },
  {
    id: 'michelle-night',
    name: 'Мишель · Ночной Неон',
    subtitle: 'Графит · Ледяной циан · Карбоновая доска',
    glbUrl: './assets/models/michelle.glb',
    bodyTint: '#a6c4e6',
    visorTint: '#38e2ff',
    jacket: '#162030',
    jacketAccent: '#38e2ff',
    shoulders: '#24344c',
    pants: '#111722',
    boots: '#0e1116',
    gloves: '#10141b',
    helmet: '#1b2638',
    goggles: '#38e2ff',
    gogglesFrame: '#0f1319',
    pack: '#1a2029',
    packStrap: '#38e2ff',
    boardTop: '#131c2b',
    boardStripe: '#38e2ff',
    boardBase: '#0d1015',
    scarfEdge: '#38e2ff',
    scarfCore: '#11151c',
    scarfTip: '#f0ede5',
    swatch: ['#162030', '#a6c4e6', '#38e2ff'],
    jacketRoughness: 0.68,
    helmetRoughness: 0.24,
  },
  {
    id: 'michelle-spring',
    name: 'Мишель · Шалфей',
    subtitle: 'Весенние луга · Изумрудная доска',
    glbUrl: './assets/models/michelle.glb',
    bodyTint: '#d6f0d8',
    visorTint: '#34e884',
    jacket: '#2c5442',
    jacketAccent: '#f2c14e',
    shoulders: '#e8eee6',
    pants: '#1d2b24',
    boots: '#181c1a',
    gloves: '#1c2620',
    helmet: '#2a4a3a',
    goggles: '#34e884',
    gogglesFrame: '#161c18',
    pack: '#223b30',
    packStrap: '#f2c14e',
    boardTop: '#1e4d3a',
    boardStripe: '#f2c14e',
    boardBase: '#111914',
    scarfEdge: '#e6f7ea',
    scarfCore: '#1e4d3a',
    scarfTip: '#f2c14e',
    swatch: ['#d6f0d8', '#1e4d3a', '#f2c14e'],
    jacketRoughness: 0.72,
    helmetRoughness: 0.25,
  },
  {
    id: 'michelle-summer',
    name: 'Мишель · Закат',
    subtitle: 'Тёплая терракота · Алый карвинг',
    glbUrl: './assets/models/michelle.glb',
    bodyTint: '#ffd8c4',
    visorTint: '#ff6328',
    jacket: '#b4482a',
    jacketAccent: '#ffe29a',
    shoulders: '#f5ece4',
    pants: '#281d1a',
    boots: '#1a1412',
    gloves: '#201815',
    helmet: '#c94e2c',
    goggles: '#ff6328',
    gogglesFrame: '#1f1614',
    pack: '#3a221b',
    packStrap: '#ff8f3a',
    boardTop: '#b83c24',
    boardStripe: '#ffe29a',
    boardBase: '#161110',
    scarfEdge: '#fff1e6',
    scarfCore: '#b83c24',
    scarfTip: '#ff9422',
    swatch: ['#ffd8c4', '#b83c24', '#ff9422'],
    jacketRoughness: 0.7,
    helmetRoughness: 0.25,
  },
];

export function getSkinById(id: string | null): RiderSkin {
  if (!id) return RIDER_SKINS[0];
  return RIDER_SKINS.find((s) => s.id === id) ?? RIDER_SKINS[0];
}
