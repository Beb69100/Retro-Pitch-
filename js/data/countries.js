// Base de données mondiale fictive — 7 pays × 2 divisions (272 clubs)

export const WEATHER_TYPES = {
  CLEAR: { id: 'CLEAR', label: 'Dégagé', icon: '☀️', shotErr: 1.0, passSpd: 1.0, stamina: 1.0, injRisk: 1.0 },
  RAIN:  { id: 'RAIN',  label: 'Pluie',  icon: '🌧️', shotErr: 1.12, passSpd: 1.14, stamina: 1.08, injRisk: 1.18 },
  WIND:  { id: 'WIND',  label: 'Vent fort', icon: '💨', shotErr: 1.18, passSpd: 0.94, stamina: 1.03, injRisk: 1.0 },
  SNOW:  { id: 'SNOW',  label: 'Neige',  icon: '❄️', shotErr: 1.22, passSpd: 0.86, stamina: 1.18, injRisk: 1.24 },
  HEAT:  { id: 'HEAT',  label: 'Chaleur', icon: '🔥', shotErr: 1.02, passSpd: 1.0, stamina: 1.28, injRisk: 1.08 },
};

function numColorFor(hex) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? '#111827' : '#ffffff';
}

// Tuple compact : [id, nom, trigramme, réputation, maillot, col/trim, short, extMaillot, extTrim, extShort]
function makeClub(row) {
  const [id, name, short, rep, shirt, trim, shorts, altShirt, altTrim, altShorts] = row;
  return {
    id, name, short, rep,
    homeKit: { name: 'Dom.', shirt, trim, shorts, socks: shirt, num: numColorFor(shirt) },
    awayKit: { name: 'Ext.', shirt: altShirt, trim: altTrim, shorts: altShorts, socks: altShirt, num: numColorFor(altShirt) },
  };
}

export const COUNTRY_ORDER = ['FRA', 'ENG', 'ESP', 'ITA', 'GER', 'NED', 'POR'];

export const COUNTRIES = {
  ENG: {
    id: 'ENG', name: 'Angleterre', flag: '🏴',
    winterSnow: 0.08, rainBase: 0.34, heatBase: 0.04,
    divisions: {
      1: {
        name: 'Premier Cercle', promote: 0, playoff: 0, relegate: 3, euroCL: 4, euroEL: 2, euroConf: 1,
        clubs: [
          ['eng_nmc', 'Ciel de Manchester', 'CMC', 91, '#6cabdd', '#ffffff', '#ffffff', '#1c2c5b', '#facc15', '#1c2c5b'],
          ['eng_can', 'Canonniers du Nord', 'CAN', 89, '#ef0107', '#ffffff', '#ffffff', '#111827', '#ef0107', '#111827'],
          ['eng_rdm', 'Rouges de la Mersey', 'RDM', 89, '#c8102e', '#f6eb61', '#c8102e', '#111827', '#00b2a9', '#111827'],
          ['eng_bdf', 'Bleus de Fulham', 'BDF', 84, '#034694', '#ffffff', '#034694', '#f8fafc', '#034694', '#f8fafc'],
          ['eng_epn', 'Éperons du Nord', 'EPN', 82, '#ffffff', '#132257', '#132257', '#132257', '#ffffff', '#132257'],
          ['eng_dmn', 'Diables de Manchester', 'DMN', 82, '#da291c', '#000000', '#ffffff', '#1d3557', '#e5e7eb', '#1d3557'],
          ['eng_vlm', 'Bordeaux des Midlands', 'BDM', 82, '#670e36', '#95bfe5', '#ffffff', '#f8fafc', '#670e36', '#670e36'],
          ['eng_ptn', 'Pies de Tyneside', 'PTN', 81, '#111827', '#ffffff', '#111827', '#f8fafc', '#111827', '#111827'],
          ['eng_mds', 'Mouettes du Sussex', 'MDS', 77, '#0057b8', '#ffffff', '#0057b8', '#1f2937', '#facc15', '#1f2937'],
          ['eng_mde', 'Marteaux de l\'Est', 'MDE', 76, '#7a263a', '#1bb1e7', '#ffffff', '#f8fafc', '#7a263a', '#7a263a'],
          ['eng_bdt', 'Blancs de la Tamise', 'BDT', 74, '#ffffff', '#000000', '#000000', '#b91c1c', '#ffffff', '#111827'],
          ['eng_ags', 'Aigles du Sud', 'AGS', 74, '#1b458f', '#c4122e', '#1b458f', '#facc15', '#1b458f', '#1b458f'],
          ['eng_abo', 'Abeilles de l\'Ouest', 'ABO', 73, '#e30613', '#ffffff', '#111827', '#1e293b', '#facc15', '#1e293b'],
          ['eng_cdc', 'Cerises de la Côte', 'CDC', 73, '#da291c', '#111827', '#111827', '#f8fafc', '#da291c', '#da291c'],
          ['eng_fds', 'Forêt de Sherwood', 'FDS', 73, '#dd0000', '#ffffff', '#ffffff', '#111827', '#dd0000', '#111827'],
          ['eng_blm', 'Bleus de la Mersey', 'BLM', 72, '#003399', '#ffffff', '#ffffff', '#f8fafc', '#003399', '#003399'],
          ['eng_lbc', 'Loups du Black Country', 'LBC', 72, '#fdb913', '#231f20', '#231f20', '#1e293b', '#fdb913', '#1e293b'],
          ['eng_rnm', 'Renards des Midlands', 'RNM', 70, '#003090', '#fdbe11', '#ffffff', '#1f2937', '#f8fafc', '#1f2937'],
          ['eng_sdh', 'Saints du Hampshire', 'SDH', 69, '#d71920', '#ffffff', '#111827', '#facc15', '#1d4ed8', '#1d4ed8'],
          ['eng_tds', 'Tracteurs du Suffolk', 'TDS', 68, '#0050a0', '#ffffff', '#ffffff', '#f8fafc', '#0050a0', '#0050a0'],
        ].map(makeClub),
      },
      2: {
        name: 'Championnat D2', promote: 2, playoff: 4, relegate: 3, euroCL: 0, euroEL: 0, euroConf: 0,
        clubs: [
          ['eng_pdy', 'Paons du Yorkshire', 'PDY', 71, '#f8fafc', '#1d428a', '#f8fafc', '#1d428a', '#ffcd00', '#1d428a'],
          ['eng_cdl', 'Clarets du Lancashire', 'CDL', 69, '#6c1d45', '#99d6ea', '#99d6ea', '#f8fafc', '#6c1d45', '#6c1d45'],
          ['eng_lda', 'Lames d\'Acier', 'LDA', 69, '#ee2737', '#ffffff', '#111827', '#1e293b', '#ee2737', '#1e293b'],
          ['eng_cnw', 'Chats Noirs du Wear', 'CNW', 67, '#eb172b', '#ffffff', '#111827', '#1e3a8a', '#ffffff', '#1e3a8a'],
          ['eng_bdt2', 'Boro du Tees', 'BTR', 67, '#e21b23', '#ffffff', '#e21b23', '#1e293b', '#93c5fd', '#1e293b'],
          ['eng_gdh', 'Grives de Sandwell', 'GDS', 66, '#122f67', '#ffffff', '#ffffff', '#facc15', '#14532d', '#14532d'],
          ['eng_cdn', 'Canaris de Norfolk', 'CDN', 66, '#fff200', '#00a650', '#00a650', '#14532d', '#fff200', '#14532d'],
          ['eng_cdm', 'Ciel des Midlands', 'CDW', 65, '#66b2e8', '#1f2937', '#66b2e8', '#1f2937', '#66b2e8', '#1f2937'],
          ['eng_fdh', 'Frelons du Hertford', 'FDH', 65, '#fbee23', '#111827', '#111827', '#111827', '#fbee23', '#111827'],
          ['eng_cdb', 'Chapeliers de Bedford', 'CDB', 65, '#f78f1e', '#002d62', '#002d62', '#f8fafc', '#f78f1e', '#002d62'],
          ['eng_pds', 'Potiers du Stafford', 'PDS', 64, '#e03a3e', '#ffffff', '#ffffff', '#111827', '#e03a3e', '#111827'],
          ['eng_tdh', 'Tigres du Humber', 'TDH', 64, '#f5a12d', '#111827', '#111827', '#f8fafc', '#f5a12d', '#111827'],
          ['eng_rga', 'Rouge-Gorges d\'Avon', 'RGA', 64, '#e21836', '#ffffff', '#ffffff', '#1f2937', '#facc15', '#1f2937'],
          ['eng_cdg', 'Cygnes de Galles', 'CDG', 63, '#f8fafc', '#111827', '#f8fafc', '#111827', '#f8fafc', '#111827'],
          ['eng_ldb', 'Lions de Bermondsey', 'LDB', 63, '#001d5e', '#ffffff', '#001d5e', '#f8fafc', '#001d5e', '#001d5e'],
          ['eng_cdo', 'Cercles de l\'Ouest', 'CDO', 63, '#1d5ba4', '#ffffff', '#ffffff', '#111827', '#ef4444', '#111827'],
          ['eng_rdb', 'Roses de Blackburn', 'RDB', 63, '#009ee0', '#ffffff', '#ffffff', '#111827', '#009ee0', '#111827'],
          ['eng_lbn', 'Lys Blancs de Preston', 'LBN', 62, '#f8fafc', '#002f6c', '#002f6c', '#14532d', '#f8fafc', '#14532d'],
          ['eng_hsy', 'Hiboux du Sud Yorkshire', 'HSY', 62, '#0033a0', '#ffffff', '#111827', '#f8fafc', '#0033a0', '#0033a0'],
          ['eng_bgs', 'Bleus de Galles du Sud', 'BGS', 62, '#0070b5', '#ffffff', '#f8fafc', '#b91c1c', '#ffffff', '#b91c1c'],
          ['eng_bdt3', 'Béliers du Trent', 'BRT', 62, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['eng_pdd', 'Pèlerins du Devon', 'PDD', 60, '#00563f', '#ffffff', '#111827', '#f8fafc', '#00563f', '#00563f'],
          ['eng_bds', 'Bleus du Solent', 'BSL', 60, '#001489', '#ffffff', '#f8fafc', '#facc15', '#001489', '#001489'],
          ['eng_tdo', 'Taureaux d\'Oxford', 'TDO', 58, '#facc15', '#0c2340', '#0c2340', '#0c2340', '#facc15', '#0c2340'],
        ].map(makeClub),
      },
    },
  },

  ESP: {
    id: 'ESP', name: 'Espagne', flag: '🇪🇸',
    winterSnow: 0.01, rainBase: 0.16, heatBase: 0.30,
    divisions: {
      1: {
        name: 'Primera División', promote: 0, playoff: 0, relegate: 3, euroCL: 4, euroEL: 2, euroConf: 1,
        clubs: [
          ['esp_ctb', 'Cité Blanche', 'CTB', 92, '#ffffff', '#eab308', '#ffffff', '#1e293b', '#facc15', '#1e293b'],
          ['esp_blg', 'Blaugrana de Catalogne', 'BLG', 90, '#004d98', '#a50044', '#004d98', '#111827', '#eab308', '#111827'],
          ['esp_mcl', 'Matelassiers de Madrid', 'MCL', 86, '#cb3524', '#ffffff', '#1d3557', '#1d3557', '#cb3524', '#1d3557'],
          ['esp_lbn', 'Lions de Biscaye', 'LBS', 82, '#ee2523', '#ffffff', '#111827', '#111827', '#ee2523', '#111827'],
          ['esp_bsk', 'Bleus du Guipuscoa', 'BGP', 81, '#0067b1', '#ffffff', '#ffffff', '#111827', '#38bdf8', '#111827'],
          ['esp_smj', 'Sous-Marin Jaune', 'SMJ', 80, '#f7e017', '#005187', '#f7e017', '#7f1d1d', '#f7e017', '#7f1d1d'],
          ['esp_vba', 'Vert-Blanc d\'Andalousie', 'VBA', 79, '#00954c', '#ffffff', '#ffffff', '#14532d', '#facc15', '#14532d'],
          ['esp_grn', 'Blanc-Rouge de Gérone', 'BRG', 78, '#cd2534', '#ffffff', '#cd2534', '#1e293b', '#f8fafc', '#1e293b'],
          ['esp_rns', 'Rouges du Nervión', 'RNV', 77, '#f8fafc', '#d71920', '#f8fafc', '#b91c1c', '#f8fafc', '#b91c1c'],
          ['esp_chv', 'Chauve-Souris du Turia', 'CST', 75, '#f8fafc', '#111827', '#111827', '#1e293b', '#f97316', '#1e293b'],
          ['esp_rnv', 'Rouges de Navarre', 'RDN', 74, '#b81d24', '#0e2240', '#0e2240', '#f8fafc', '#b81d24', '#0e2240'],
          ['esp_cgv', 'Célestes de Vigo', 'CDV', 74, '#8ac3ee', '#b22234', '#f8fafc', '#1e293b', '#8ac3ee', '#1e293b'],
          ['esp_idb', 'Îles des Baléares', 'IDB', 73, '#e20613', '#111827', '#111827', '#f8fafc', '#e20613', '#e20613'],
          ['esp_bms', 'Banlieue Sud de Madrid', 'BSM', 73, '#005999', '#f8fafc', '#005999', '#b91c1c', '#f8fafc', '#b91c1c'],
          ['esp_efv', 'Éclair de Vallecas', 'EDV', 72, '#f8fafc', '#d71920', '#f8fafc', '#111827', '#d71920', '#111827'],
          ['esp_gza', 'Glorieux d\'Alava', 'GDA', 71, '#004d9e', '#ffffff', '#004d9e', '#111827', '#f8fafc', '#111827'],
          ['esp_jgc', 'Jaunes de Grande Canarie', 'JGC', 71, '#ffe600', '#0038a8', '#0038a8', '#0038a8', '#ffe600', '#0038a8'],
          ['esp_pbc', 'Perruches de Barcelone', 'PBC', 70, '#007fc8', '#ffffff', '#007fc8', '#b91c1c', '#f8fafc', '#b91c1c'],
          ['esp_lcr', 'Lauriers de Leganés', 'LDL', 69, '#004f9f', '#ffffff', '#004f9f', '#14532d', '#f8fafc', '#14532d'],
          ['esp_pvc', 'Pucela de Castille', 'PDC', 68, '#5a2d81', '#ffffff', '#ffffff', '#1e293b', '#facc15', '#1e293b'],
        ].map(makeClub),
      },
      2: {
        name: 'Segunda División', promote: 2, playoff: 4, relegate: 4, euroCL: 0, euroEL: 0, euroConf: 0,
        clubs: [
          ['esp_rgl', 'Rojiblancos d\'Almería', 'RGA', 69, '#e60012', '#ffffff', '#e60012', '#1e293b', '#f8fafc', '#1e293b'],
          ['esp_gnd', 'Grenats de l\'Alhambra', 'GRN', 68, '#c8102e', '#ffffff', '#0055a4', '#111827', '#c8102e', '#111827'],
          ['esp_bcz', 'Baie de Cadix', 'BDC', 68, '#ffd100', '#0033a0', '#0033a0', '#0033a0', '#ffd100', '#0033a0'],
          ['esp_rsd', 'Racing de Santander', 'RSN', 67, '#008c45', '#ffffff', '#111827', '#111827', '#008c45', '#111827'],
          ['esp_lmn', 'Lions de l\'Èbre', 'LDE', 66, '#f8fafc', '#004b9b', '#004b9b', '#111827', '#facc15', '#111827'],
          ['esp_eov', 'Carbayones d\'Oviedo', 'CDO', 66, '#0051a5', '#facc15', '#f8fafc', '#f8fafc', '#0051a5', '#0051a5'],
          ['esp_rgi', 'Rouge-Blanc de Gijón', 'RBG', 66, '#d91a21', '#ffffff', '#1d3557', '#1d3557', '#f8fafc', '#1d3557'],
          ['esp_evc', 'Étoile d\'Elche', 'EDE', 66, '#f8fafc', '#00843d', '#f8fafc', '#14532d', '#f8fafc', '#14532d'],
          ['esp_gvl', 'Grenats du Levant', 'GDL', 66, '#004d98', '#b81d24', '#004d98', '#111827', '#eab308', '#111827'],
          ['esp_arm', 'Armuriers d\'Eibar', 'ADE', 65, '#8a1538', '#0046ad', '#0046ad', '#f8fafc', '#8a1538', '#8a1538'],
          ['esp_cdh', 'Corogne de Galice', 'CDG', 65, '#0059b3', '#ffffff', '#0059b3', '#111827', '#f8fafc', '#111827'],
          ['esp_mco', 'Côte de Málaga', 'CDM', 64, '#0082c8', '#ffffff', '#f8fafc', '#1e293b', '#0082c8', '#1e293b'],
          ['esp_brc', 'Blanc-Noir de Burgos', 'BNB', 63, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['esp_cdt', 'Île de Tenerife', 'IDT', 63, '#f8fafc', '#0050a0', '#0050a0', '#0050a0', '#f8fafc', '#0050a0'],
          ['esp_sdh', 'Haut-Aragon', 'HAR', 63, '#9d1b32', '#1d3557', '#1d3557', '#f8fafc', '#9d1b32', '#9d1b32'],
          ['esp_alb', 'Manche de l\'Albacete', 'MDA', 62, '#f8fafc', '#b91c1c', '#f8fafc', '#1e293b', '#f8fafc', '#1e293b'],
          ['esp_mir', 'Miranda du Nord', 'MDN', 61, '#d71920', '#111827', '#111827', '#f8fafc', '#d71920', '#d71920'],
          ['esp_cas', 'Noir-Blanc de Castellón', 'NBC', 61, '#111827', '#ffffff', '#f8fafc', '#b91c1c', '#ffffff', '#b91c1c'],
          ['esp_crd', 'Califes de Cordoue', 'CDC', 61, '#007a33', '#ffffff', '#f8fafc', '#111827', '#007a33', '#111827'],
          ['esp_fct', 'Port de Carthagène', 'PDC', 60, '#111827', '#ffffff', '#111827', '#eab308', '#111827', '#111827'],
          ['esp_rfr', 'Verts de Ferrol', 'VDF', 60, '#007a3d', '#ffffff', '#007a3d', '#f8fafc', '#007a3d', '#007a3d'],
          ['esp_eld', 'Bleu-Grenat d\'Elda', 'BGE', 59, '#0046ad', '#b81d24', '#0046ad', '#f8fafc', '#0046ad', '#0046ad'],
        ].map(makeClub),
      },
    },
  },

  ITA: {
    id: 'ITA', name: 'Italie', flag: '🇮🇹',
    winterSnow: 0.04, rainBase: 0.24, heatBase: 0.22,
    divisions: {
      1: {
        name: 'Serie A', promote: 0, playoff: 0, relegate: 3, euroCL: 4, euroEL: 2, euroConf: 1,
        clubs: [
          ['ita_lmb', 'Lombardie Noir-Bleu', 'LNB', 90, '#010e80', '#111827', '#111827', '#f8fafc', '#010e80', '#f8fafc'],
          ['ita_dml', 'Diables de Milan', 'DML', 86, '#fb090b', '#111827', '#111827', '#f8fafc', '#fb090b', '#f8fafc'],
          ['ita_zbt', 'Zèbres de Turin', 'ZBT', 86, '#111827', '#ffffff', '#111827', '#facc15', '#111827', '#111827'],
          ['ita_pdn', 'Parthénope de Naples', 'PDN', 85, '#12a0d7', '#ffffff', '#ffffff', '#1b263b', '#12a0d7', '#1b263b'],
          ['ita_dlb', 'Déesse de Bergame', 'DDB', 84, '#1e71b8', '#111827', '#111827', '#f8fafc', '#1e71b8', '#f8fafc'],
          ['ita_lpr', 'Louve du Tibre', 'LDT', 82, '#8e1f2f', '#f0bc42', '#8e1f2f', '#f8fafc', '#8e1f2f', '#8e1f2f'],
          ['ita_abc', 'Aigles de la Capitale', 'ADC', 80, '#87d8f7', '#ffffff', '#ffffff', '#1e293b', '#87d8f7', '#1e293b'],
          ['ita_gvt', 'Violets de Toscane', 'VDT', 79, '#482e92', '#ffffff', '#482e92', '#f8fafc', '#482e92', '#482e92'],
          ['ita_rbe', 'Tours d\'Émilie', 'TDE', 78, '#1a2f48', '#a21c26', '#1a2f48', '#f8fafc', '#a21c26', '#1a2f48'],
          ['ita_ttr', 'Taureaux de Turin', 'TDT', 76, '#8a1e03', '#ffffff', '#8a1e03', '#f8fafc', '#8a1e03', '#8a1e03'],
          ['ita_grd', 'Griffons de Ligurie', 'GDL', 73, '#a41c24', '#162b4d', '#162b4d', '#f8fafc', '#162b4d', '#162b4d'],
          ['ita_zfr', 'Zèbres du Frioul', 'ZDF', 73, '#111827', '#ffffff', '#111827', '#facc15', '#111827', '#111827'],
          ['ita_brm', 'Brianza Rouge', 'BRR', 72, '#d61f26', '#ffffff', '#d61f26', '#f8fafc', '#d61f26', '#d61f26'],
          ['ita_crp', 'Croisés de Parme', 'CDP', 71, '#f8fafc', '#111827', '#111827', '#facc15', '#003399', '#003399'],
          ['ita_lco', 'Lac de Côme', 'LDC', 71, '#005eb8', '#ffffff', '#005eb8', '#f8fafc', '#005eb8', '#005eb8'],
          ['ita_vrs', 'Vérone Scaligera', 'VRS', 70, '#0033a0', '#ffcc00', '#0033a0', '#ffcc00', '#0033a0', '#0033a0'],
          ['ita_rds', 'Rouge-Bleu de Sardaigne', 'RBS', 70, '#002350', '#c8102e', '#002350', '#f8fafc', '#002350', '#002350'],
          ['ita_tdc', 'Toscane Bleue', 'TCB', 69, '#005baa', '#ffffff', '#005baa', '#f8fafc', '#005baa', '#005baa'],
          ['ita_lps', 'Loups du Salento', 'LDS', 69, '#ffdd00', '#da291c', '#0033a0', '#f8fafc', '#da291c', '#0033a0'],
          ['ita_lgv', 'Lagune de Venise', 'LDV', 68, '#111827', '#f97316', '#111827', '#f8fafc', '#14532d', '#111827'],
        ].map(makeClub),
      },
      2: {
        name: 'Serie B', promote: 2, playoff: 6, relegate: 4, euroCL: 0, euroEL: 0, euroConf: 0,
        clubs: [
          ['ita_nvp', 'Noir-Vert de Modène', 'NVM', 71, '#008c45', '#111827', '#111827', '#f8fafc', '#008c45', '#008c45'],
          ['ita_rgp', 'Aigles de Palerme', 'APL', 68, '#f5a9bc', '#111827', '#111827', '#111827', '#f5a9bc', '#111827'],
          ['ita_mgn', 'Marins de Gênes', 'MDG', 68, '#004b9b', '#ffffff', '#f8fafc', '#f8fafc', '#004b9b', '#004b9b'],
          ['ita_vgc', 'Gris-Rouge de Crémone', 'GRC', 67, '#b51e23', '#6b7280', '#6b7280', '#f8fafc', '#b51e23', '#b51e23'],
          ['ita_tps', 'Tour Penchée de Pise', 'TPP', 67, '#003399', '#111827', '#111827', '#f8fafc', '#003399', '#003399'],
          ['ita_gsl', 'Grenats de Salerne', 'GSL', 67, '#6b1d2f', '#ffffff', '#6b1d2f', '#f8fafc', '#6b1d2f', '#6b1d2f'],
          ['ita_flz', 'Lions de Frosinone', 'LDF', 66, '#facc15', '#1d4ed8', '#1d4ed8', '#1d4ed8', '#facc15', '#1d4ed8'],
          ['ita_agp', 'Aigles de La Spezia', 'ALS', 65, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['ita_cdp', 'Coqs des Pouilles', 'CPP', 64, '#f8fafc', '#d71920', '#f8fafc', '#d71920', '#f8fafc', '#d71920'],
          ['ita_lbr', 'Lionnes de Brescia', 'LBR', 64, '#0046ad', '#ffffff', '#0046ad', '#f8fafc', '#0046ad', '#0046ad'],
          ['ita_gcl', 'Aigles de Calabre', 'ACA', 64, '#facc15', '#c8102e', '#111827', '#111827', '#facc15', '#111827'],
          ['ita_gmd', 'Canaris de Modène', 'CMD', 63, '#facc15', '#0033a0', '#0033a0', '#f8fafc', '#0033a0', '#0033a0'],
          ['ita_nbe', 'Grenats de Reggio', 'GRG', 62, '#7b112c', '#ffffff', '#1d3557', '#f8fafc', '#7b112c', '#7b112c'],
          ['ita_lcp', 'Loups de Cosenza', 'LCO', 62, '#003399', '#b91c1c', '#003399', '#f8fafc', '#b91c1c', '#003399'],
          ['ita_rgr', 'Rossoblù de Mantoue', 'RBM', 61, '#d71920', '#ffffff', '#d71920', '#111827', '#d71920', '#111827'],
          ['ita_cbl', 'Blanc-Bleu de Cesena', 'BBC', 61, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['ita_tvt', 'Tyrol du Sud', 'TDS', 61, '#f8fafc', '#c8102e', '#c8102e', '#c8102e', '#f8fafc', '#c8102e'],
          ['ita_jvs', 'Guêpes de Stabia', 'GDS', 60, '#facc15', '#003399', '#003399', '#003399', '#facc15', '#003399'],
          ['ita_dci', 'Citadelle de Vénétie', 'CDV', 60, '#722f37', '#f8fafc', '#722f37', '#f8fafc', '#722f37', '#722f37'],
          ['ita_mca', 'Marbre de Carrare', 'MDC', 59, '#facc15', '#0056b3', '#0056b3', '#f8fafc', '#0056b3', '#0056b3'],
        ].map(makeClub),
      },
    },
  },

  GER: {
    id: 'GER', name: 'Allemagne', flag: '🇩🇪',
    winterSnow: 0.14, rainBase: 0.28, heatBase: 0.06,
    divisions: {
      1: {
        name: 'Bundesliga 1', promote: 0, playoff: 0, relegate: 3, euroCL: 4, euroEL: 2, euroConf: 1,
        clubs: [
          ['ger_rbv', 'Rouges de Bavière', 'RDB', 91, '#dc052d', '#ffffff', '#dc052d', '#111827', '#eab308', '#111827'],
          ['ger_rln', 'Rouge-Noir du Rhin', 'RNR', 88, '#111827', '#e32221', '#111827', '#f8fafc', '#e32221', '#111827'],
          ['ger_jnr', 'Jaune-Noir de la Ruhr', 'JNR', 85, '#fde100', '#111827', '#111827', '#111827', '#fde100', '#111827'],
          ['ger_esx', 'Étoiles de Saxe', 'EDS', 84, '#dd0741', '#ffffff', '#dd0741', '#1e293b', '#dd0741', '#1e293b'],
          ['ger_ssw', 'Souabe Blanc-Rouge', 'SBR', 81, '#ffffff', '#e32219', '#ffffff', '#111827', '#e32219', '#111827'],
          ['ger_amc', 'Aigles du Main', 'ADM', 80, '#e1000f', '#111827', '#111827', '#f8fafc', '#111827', '#111827'],
          ['ger_lvw', 'Loups de Basse-Saxe', 'LBS', 76, '#65b32e', '#ffffff', '#65b32e', '#111827', '#65b32e', '#111827'],
          ['ger_nbs', 'Noir de la Forêt', 'NDF', 76, '#111827', '#d71920', '#111827', '#f8fafc', '#d71920', '#d71920'],
          ['ger_pbr', 'Poulains du Bas-Rhin', 'PBR', 75, '#f8fafc', '#111827', '#f8fafc', '#111827', '#22c55e', '#111827'],
          ['ger_crw', 'Clé de la Weser', 'CDW', 74, '#1d9053', '#ffffff', '#ffffff', '#111827', '#1d9053', '#111827'],
          ['ger_bkh', 'Bleus du Kraichgau', 'BDK', 74, '#1c63b7', '#ffffff', '#1c63b7', '#f8fafc', '#1c63b7', '#1c63b7'],
          ['ger_rmz', 'Rouges du Rhin-Main', 'RRM', 73, '#c3141e', '#ffffff', '#c3141e', '#1e293b', '#f8fafc', '#1e293b'],
          ['ger_fsb', 'Fugger de Souabe', 'FDS', 72, '#ba3733', '#006633', '#f8fafc', '#111827', '#facc15', '#111827'],
          ['ger_fhb', 'Fer de Berlin-Est', 'FBE', 72, '#d4011d', '#ffffff', '#d4011d', '#111827', '#d4011d', '#111827'],
          ['ger_bhr', 'Bleus de Bochum', 'BBO', 69, '#005ca9', '#ffffff', '#005ca9', '#f8fafc', '#005ca9', '#005ca9'],
          ['ger_gkp', 'Guerriers du port', 'GDP', 69, '#623b2a', '#ffffff', '#623b2a', '#f8fafc', '#623b2a', '#623b2a'],
          ['ger_hbr', 'Haute-Brenz', 'HBR', 69, '#e2001a', '#003882', '#e2001a', '#f8fafc', '#e2001a', '#003882'],
          ['ger_kln', 'Cigognes du Nord', 'CDN', 68, '#0054a6', '#ffffff', '#ffffff', '#b91c1c', '#f8fafc', '#b91c1c'],
        ].map(makeClub),
      },
      2: {
        name: 'Bundesliga 2', promote: 2, playoff: 1, relegate: 3, euroCL: 0, euroEL: 0, euroConf: 0,
        clubs: [
          ['ger_bcn', 'Boucs de Rhénanie', 'BCR', 71, '#f8fafc', '#ed1c24', '#ed1c24', '#ed1c24', '#f8fafc', '#ed1c24'],
          ['ger_dhe', 'Dinosaures de l\'Elbe', 'DDE', 70, '#f8fafc', '#005ca9', '#ed1c24', '#1e3a8a', '#f8fafc', '#1e3a8a'],
          ['ger_obc', 'Ours de Berlin', 'OBE', 69, '#005ca9', '#ffffff', '#005ca9', '#f8fafc', '#005ca9', '#005ca9'],
          ['ger_mrd', 'Mineurs de la Ruhr', 'MDR', 68, '#004d9d', '#ffffff', '#004d9d', '#f8fafc', '#004d9d', '#004d9d'],
          ['ger_frh', 'Fortuna du Rhin', 'FDR', 68, '#da251d', '#ffffff', '#da251d', '#111827', '#f8fafc', '#111827'],
          ['ger_rln2', 'Rouges de la Leine', 'RLL', 67, '#1b7a3d', '#111827', '#111827', '#f8fafc', '#1b7a3d', '#111827'],
          ['ger_cfr', 'Club de Franconie', 'CDF', 66, '#aa1124', '#111827', '#111827', '#f8fafc', '#aa1124', '#aa1124'],
          ['ger_dpl', 'Diables du Palatinat', 'DDP', 66, '#cc0000', '#ffffff', '#f8fafc', '#111827', '#cc0000', '#111827'],
          ['ger_bdk', 'Bleus de Bade', 'BDB', 66, '#004593', '#ffffff', '#004593', '#f8fafc', '#004593', '#004593'],
          ['ger_pbd', 'Paderborn d\'Est', 'PDE', 65, '#0055a4', '#111827', '#111827', '#f8fafc', '#0055a4', '#0055a4'],
          ['ger_dmd', 'Lys de Hesse', 'LDH', 65, '#004e9e', '#ffffff', '#004e9e', '#f8fafc', '#004e9e', '#004e9e'],
          ['ger_trf', 'Trèfles de Franconie', 'TDF', 64, '#009932', '#ffffff', '#009932', '#111827', '#009932', '#111827'],
          ['ger_evb', 'Elves de la Sarre', 'EDS', 63, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['ger_mbd', 'Bleus de Magdebourg', 'BMG', 63, '#0066b3', '#ffffff', '#0066b3', '#111827', '#f8fafc', '#111827'],
          ['ger_bns', 'Lions de Brunswick', 'LDB', 61, '#facc15', '#0033a0', '#0033a0', '#0033a0', '#facc15', '#0033a0'],
          ['ger_mns', 'Aigles de Münster', 'ADM2', 60, '#111827', '#008c45', '#111827', '#f8fafc', '#008c45', '#008c45'],
          ['ger_spu', 'Moineaux d\'Ulm', 'MDU', 60, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['ger_jrg', 'Ratisbonne du Danube', 'RDD', 60, '#da251d', '#ffffff', '#da251d', '#111827', '#f8fafc', '#111827'],
        ].map(makeClub),
      },
    },
  },

  FRA: {
    id: 'FRA', name: 'France', flag: '🇫🇷',
    winterSnow: 0.05, rainBase: 0.25, heatBase: 0.14,
    divisions: {
      1: {
        name: 'Ligue 1', promote: 0, playoff: 0, relegate: 3, euroCL: 4, euroEL: 2, euroConf: 1,
        clubs: [
          ['fra_cap', 'Capital Bleu', 'CAP', 90, '#004170', '#da291c', '#004170', '#f8fafc', '#004170', '#f8fafc'],
          ['fra_pho', 'Olympique Phocée', 'PHO', 82, '#ffffff', '#2faee0', '#ffffff', '#1e3a8a', '#2faee0', '#1e3a8a'],
          ['fra_roc', 'Rocher Princier', 'ROC', 83, '#e51b23', '#ffffff', '#ffffff', '#1e293b', '#e51b23', '#1e293b'],
          ['fra_nmt', 'Nord Métropole', 'NMT', 81, '#e01e13', '#233163', '#233163', '#f8fafc', '#e01e13', '#233163'],
          ['fra_rha', 'Rhône Athlétique', 'RHA', 80, '#ffffff', '#1d4ed8', '#ffffff', '#172554', '#e11d48', '#172554'],
          ['fra_azr', 'Aiglons d\'Azur', 'AZR', 79, '#111827', '#e30613', '#111827', '#f8fafc', '#e30613', '#f8fafc'],
          ['fra_sga', 'Sang et Or d\'Artois', 'SOA', 78, '#facc15', '#dc2626', '#dc2626', '#111827', '#facc15', '#111827'],
          ['fra_rmb', 'Rouge-Noir de Bretagne', 'RNB', 77, '#e11d25', '#111827', '#111827', '#f8fafc', '#111827', '#111827'],
          ['fra_fbr', 'Finistère Rouge', 'FBR', 77, '#e2001a', '#ffffff', '#e2001a', '#111827', '#e2001a', '#111827'],
          ['fra_gar', 'Violets de Garonne', 'VDG', 74, '#5b2c82', '#ffffff', '#5b2c82', '#f8fafc', '#5b2c82', '#5b2c82'],
          ['fra_rha2', 'Cigognes d\'Alsace', 'CDA', 74, '#005ca9', '#ffffff', '#005ca9', '#f8fafc', '#005ca9', '#005ca9'],
          ['fra_chp', 'Champagne Rouge', 'CHR', 73, '#d71920', '#ffffff', '#ffffff', '#1e293b', '#d71920', '#1e293b'],
          ['fra_cnl', 'Canaris de Loire', 'CDL', 72, '#facc15', '#008c45', '#008c45', '#008c45', '#facc15', '#008c45'],
          ['fra_hrl', 'Hérault Orange-Bleu', 'HOB', 71, '#1e3a8a', '#f97316', '#1e3a8a', '#f8fafc', '#f97316', '#1e3a8a'],
          ['fra_vtf', 'Verts du Forez', 'VDF', 70, '#008a3e', '#ffffff', '#ffffff', '#111827', '#008a3e', '#111827'],
          ['fra_ybn', 'Auxerre de Bourgogne', 'ADB', 70, '#f8fafc', '#0055a4', '#f8fafc', '#0055a4', '#f8fafc', '#0055a4'],
          ['fra_dnk', 'Doyens de l\'Estuaire', 'DDE', 68, '#1d3557', '#6cabdd', '#1d3557', '#f8fafc', '#1d3557', '#1d3557'],
          ['fra_anj', 'Noir-Blanc d\'Anjou', 'NBA', 68, '#111827', '#ffffff', '#111827', '#f8fafc', '#111827', '#f8fafc'],
        ].map(makeClub),
      },
      2: {
        name: 'Ligue 2', promote: 2, playoff: 3, relegate: 3, euroCL: 0, euroEL: 0, euroConf: 0,
        clubs: [
          ['fra_mzb', 'Grenats de Moselle', 'GDM', 70, '#6c1d32', '#ffffff', '#6c1d32', '#f8fafc', '#6c1d32', '#6c1d32'],
          ['fra_mrb', 'Merlus du Morbihan', 'MDM', 70, '#f37021', '#111827', '#111827', '#f8fafc', '#f37021', '#111827'],
          ['fra_cft', 'Volcans d\'Auvergne', 'VDA', 67, '#b22234', '#1d3557', '#1d3557', '#f8fafc', '#b22234', '#1d3557'],
          ['fra_pfc', 'Rive Droite Paris', 'RDP', 68, '#1b2f6c', '#6cabdd', '#1b2f6c', '#f8fafc', '#1b2f6c', '#1b2f6c'],
          ['fra_nrm', 'Vikings de Caen', 'VDC', 65, '#1d3557', '#d71920', '#1d3557', '#f8fafc', '#1d3557', '#1d3557'],
          ['fra_gng', 'Rouge-Noir d\'Armor', 'RNA', 65, '#e30613', '#111827', '#111827', '#f8fafc', '#e30613', '#111827'],
          ['fra_bta', 'Lions de Corse', 'LDC', 64, '#0055a4', '#ffffff', '#0055a4', '#f8fafc', '#0055a4', '#0055a4'],
          ['fra_aja', 'Ours d\'Ajaccio', 'ODA', 64, '#f8fafc', '#d71920', '#d71920', '#111827', '#d71920', '#111827'],
          ['fra_trp', 'Bleus de l\'Aube', 'BDA', 64, '#0055a4', '#ffffff', '#0055a4', '#f8fafc', '#0055a4', '#0055a4'],
          ['fra_amb', 'Picards d\'Amiens', 'PDA', 63, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['fra_grb', 'Alpes de Grenoble', 'ADG', 63, '#004b9b', '#ffffff', '#004b9b', '#f8fafc', '#004b9b', '#004b9b'],
          ['fra_lav', 'Tangos de Mayenne', 'TDM', 62, '#f97316', '#111827', '#111827', '#f8fafc', '#f97316', '#111827'],
          ['fra_pau', 'Jaunes du Béarn', 'JDB', 62, '#facc15', '#1d4ed8', '#1d4ed8', '#1d4ed8', '#facc15', '#1d4ed8'],
          ['fra_dkq', 'Corsaires de Dunkerque', 'CDK', 62, '#1d4ed8', '#ffffff', '#1d4ed8', '#f8fafc', '#1d4ed8', '#1d4ed8'],
          ['fra_rdz', 'Sang et Or de l\'Aveyron', 'SOA2', 62, '#d71920', '#facc15', '#d71920', '#f8fafc', '#d71920', '#d71920'],
          ['fra_anc', 'Lacs de Savoie', 'LDS', 61, '#d71920', '#ffffff', '#d71920', '#1e293b', '#f8fafc', '#1e293b'],
          ['fra_red', 'Étoile Verte de Saint-Ouen', 'EVS', 61, '#007a3d', '#ffffff', '#007a3d', '#111827', '#007a3d', '#111827'],
          ['fra_mta', 'Étang de Martigues', 'EDM', 59, '#facc15', '#b91c1c', '#b91c1c', '#111827', '#facc15', '#111827'],
        ].map(makeClub),
      },
    },
  },

  ITA_PLACEHOLDER: null,
  NED: {
    id: 'NED', name: 'Pays-Bas', flag: '🇳🇱',
    winterSnow: 0.08, rainBase: 0.32, heatBase: 0.04,
    divisions: {
      1: {
        name: 'Eredivisie', promote: 0, playoff: 0, relegate: 3, euroCL: 3, euroEL: 2, euroConf: 1,
        clubs: [
          ['ned_eih', 'Lumières d\'Eindhoven', 'LDE', 84, '#e30613', '#ffffff', '#111827', '#1e293b', '#facc15', '#1e293b'],
          ['ned_ams', 'Lanciers d\'Amsterdam', 'LDA', 83, '#ffffff', '#d2122e', '#ffffff', '#111827', '#38bdf8', '#111827'],
          ['ned_rtd', 'Port de Rotterdam', 'PDR', 83, '#d71920', '#ffffff', '#111827', '#14532d', '#f8fafc', '#14532d'],
          ['ned_azn', 'Fromagers d\'Alkmaar', 'FDA', 78, '#dd071e', '#ffffff', '#ffffff', '#1e293b', '#dd071e', '#1e293b'],
          ['ned_twe', 'Chevaux de Twente', 'CDT', 78, '#e30613', '#ffffff', '#e30613', '#111827', '#e30613', '#111827'],
          ['ned_utr', 'Dom d\'Utrecht', 'DDU', 74, '#d71920', '#ffffff', '#d71920', '#1e3a8a', '#f8fafc', '#1e3a8a'],
          ['ned_gae', 'Aigles d\'IJssel', 'ADI', 71, '#d71920', '#facc15', '#d71920', '#14532d', '#facc15', '#14532d'],
          ['ned_hvn', 'Cœurs de Frise', 'CDF', 71, '#0057b8', '#ffffff', '#f8fafc', '#111827', '#0057b8', '#111827'],
          ['ned_nec', 'Impériaux de Nimègue', 'IDN', 71, '#14532d', '#d71920', '#111827', '#f8fafc', '#14532d', '#14532d'],
          ['ned_spa', 'Château de Rotterdam', 'CDR', 70, '#e30613', '#ffffff', '#111827', '#1d4ed8', '#f8fafc', '#1d4ed8'],
          ['ned_fcs', 'Fort de Limbourg', 'FDL', 69, '#facc15', '#007a3d', '#007a3d', '#111827', '#facc15', '#111827'],
          ['ned_hrc', 'Noir-Blanc d\'Almelo', 'NBA', 68, '#111827', '#ffffff', '#111827', '#f8fafc', '#111827', '#f8fafc'],
          ['ned_zwl', 'Doigts Bleus de Zwolle', 'DBZ', 68, '#0057b8', '#ffffff', '#0057b8', '#f8fafc', '#0057b8', '#0057b8'],
          ['ned_wlm', 'Tricolores du Brabant', 'TDB', 68, '#d71920', '#1d4ed8', '#f8fafc', '#111827', '#d71920', '#111827'],
          ['ned_grn', 'Nord de Groningue', 'NDG', 68, '#008c45', '#ffffff', '#f8fafc', '#111827', '#008c45', '#111827'],
          ['ned_nac', 'Perles de Breda', 'PDB', 67, '#facc15', '#111827', '#111827', '#f8fafc', '#111827', '#111827'],
          ['ned_rkc', 'Jaunes de Waalwijk', 'JDW', 66, '#facc15', '#1d4ed8', '#1d4ed8', '#1d4ed8', '#facc15', '#1d4ed8'],
          ['ned_alm', 'Polder d\'Almere', 'PDA', 66, '#e30613', '#111827', '#111827', '#f8fafc', '#e30613', '#e30613'],
        ].map(makeClub),
      },
      2: {
        name: 'Eerste Divisie', promote: 2, playoff: 6, relegate: 0, euroCL: 0, euroEL: 0, euroConf: 0,
        clubs: [
          ['ned_vtd', 'Aigles d\'Arnhem', 'ADA', 65, '#facc15', '#111827', '#111827', '#111827', '#facc15', '#111827'],
          ['ned_vld', 'Oranges de Volendam', 'ODV', 65, '#f97316', '#111827', '#111827', '#f8fafc', '#f97316', '#f97316'],
          ['ned_exc', 'Rouge-Noir de Kralingen', 'RNK', 65, '#111827', '#d71920', '#111827', '#f8fafc', '#d71920', '#d71920'],
          ['ned_ado', 'Cigognes de La Haye', 'CDL', 64, '#008c45', '#facc15', '#008c45', '#111827', '#facc15', '#111827'],
          ['ned_cbu', 'Cerfs de Frise', 'CFV', 64, '#facc15', '#1d4ed8', '#1d4ed8', '#1d4ed8', '#facc15', '#1d4ed8'],
          ['ned_rod', 'Mineurs de Kerkrade', 'MDK', 63, '#facc15', '#111827', '#111827', '#111827', '#facc15', '#111827'],
          ['ned_dgc', 'Fermiers d\'Achterhoek', 'FDA2', 63, '#0057b8', '#ffffff', '#0057b8', '#f8fafc', '#0057b8', '#0057b8'],
          ['ned_emm', 'Drenthe Rouge-Blanc', 'DRB', 62, '#d71920', '#ffffff', '#d71920', '#111827', '#f8fafc', '#111827'],
          ['ned_drd', 'Moutons de Dordrecht', 'MDD', 62, '#007a3d', '#ffffff', '#007a3d', '#f8fafc', '#007a3d', '#007a3d'],
          ['ned_vvv', 'Jaunes de Venlo', 'JDV', 61, '#facc15', '#111827', '#111827', '#111827', '#facc15', '#111827'],
          ['ned_mvm', 'Étoiles de Maastricht', 'EDM', 60, '#d71920', '#ffffff', '#f8fafc', '#111827', '#d71920', '#111827'],
          ['ned_tel', 'Lions Blancs de Velsen', 'LBV', 60, '#f8fafc', '#1d4ed8', '#f8fafc', '#1d4ed8', '#f8fafc', '#1d4ed8'],
          ['ned_dbn', 'Dragons de Bois-le-Duc', 'DDB', 60, '#0057b8', '#ffffff', '#0057b8', '#f8fafc', '#0057b8', '#0057b8'],
          ['ned_hel', 'Katten de Helmond', 'KDH', 59, '#111827', '#d71920', '#111827', '#f8fafc', '#d71920', '#111827'],
          ['ned_eif', 'Bleus du Brabant', 'BDB', 59, '#0057b8', '#ffffff', '#0057b8', '#111827', '#0057b8', '#111827'],
          ['ned_oss', 'TOP de la Meuse', 'TDM', 58, '#d71920', '#ffffff', '#d71920', '#111827', '#f8fafc', '#111827'],
          ['ned_jaj', 'Jeunes d\'Amsterdam', 'JAM', 60, '#f8fafc', '#d2122e', '#f8fafc', '#111827', '#38bdf8', '#111827'],
          ['ned_jps', 'Jeunes d\'Eindhoven', 'JEI', 60, '#e30613', '#ffffff', '#111827', '#1e293b', '#facc15', '#1e293b'],
          ['ned_jaz', 'Jeunes d\'Alkmaar', 'JAZ', 59, '#dd071e', '#ffffff', '#ffffff', '#1e293b', '#dd071e', '#1e293b'],
          ['ned_jut', 'Jeunes d\'Utrecht', 'JUT', 58, '#d71920', '#ffffff', '#d71920', '#1e3a8a', '#f8fafc', '#1e3a8a'],
        ].map(makeClub),
      },
    },
  },

  POR: {
    id: 'POR', name: 'Portugal', flag: '🇵🇹',
    winterSnow: 0.0, rainBase: 0.22, heatBase: 0.28,
    divisions: {
      1: {
        name: 'Primeira Liga', promote: 0, playoff: 0, relegate: 3, euroCL: 2, euroEL: 2, euroConf: 1,
        clubs: [
          ['por_agv', 'Aigles de Lisbonne', 'ADL', 85, '#e60012', '#ffffff', '#f8fafc', '#111827', '#e60012', '#111827'],
          ['por_dgn', 'Dragons du Douro', 'DDD', 84, '#0038a8', '#ffffff', '#0038a8', '#facc15', '#0038a8', '#0038a8'],
          ['por_lvt', 'Lions de Alvalade', 'LDA', 85, '#008057', '#ffffff', '#111827', '#111827', '#008057', '#111827'],
          ['por_abg', 'Guerriers du Minho', 'GDM', 79, '#d71920', '#ffffff', '#f8fafc', '#111827', '#d71920', '#111827'],
          ['por_vgm', 'Conquérants de Guimarães', 'CDG', 76, '#f8fafc', '#111827', '#111827', '#111827', '#f8fafc', '#111827'],
          ['por_fml', 'Famalicão Bleu', 'FMB', 72, '#0033a0', '#f8fafc', '#0033a0', '#f8fafc', '#0033a0', '#0033a0'],
          ['por_mrr', 'Damier de Moreira', 'DDM', 71, '#007a3d', '#ffffff', '#007a3d', '#111827', '#f8fafc', '#111827'],
          ['por_rva', 'Fleuve de Vila do Conde', 'FVC', 71, '#007a3d', '#ffffff', '#f8fafc', '#111827', '#007a3d', '#111827'],
          ['por_csp', 'Cité de Casa Pia', 'CCP', 70, '#111827', '#f8fafc', '#111827', '#f8fafc', '#111827', '#f8fafc'],
          ['por_est', 'Canaris d\'Estoril', 'CDE', 70, '#facc15', '#0033a0', '#0033a0', '#0033a0', '#facc15', '#0033a0'],
          ['por_gvt', 'Coqs de Barcelos', 'CDB', 70, '#d71920', '#0033a0', '#0033a0', '#f8fafc', '#d71920', '#d71920'],
          ['por_bvt', 'Damier de Porto', 'DDP', 69, '#111827', '#ffffff', '#111827', '#facc15', '#111827', '#111827'],
          ['por_arc', 'Loups d\'Arouca', 'LDA2', 69, '#facc15', '#0033a0', '#0033a0', '#0033a0', '#facc15', '#0033a0'],
          ['por_saz', 'Rouges des Açores', 'RDA', 69, '#d71920', '#ffffff', '#f8fafc', '#1e293b', '#d71920', '#1e293b'],
          ['por_ndm', 'Noir-Blanc de Madère', 'NBM', 68, '#111827', '#ffffff', '#111827', '#f8fafc', '#111827', '#111827'],
          ['por_frn', 'Algarve Noir-Blanc', 'ANB', 68, '#111827', '#f8fafc', '#111827', '#f8fafc', '#111827', '#f8fafc'],
          ['por_esd', 'Étoile d\'Amadora', 'EDA', 67, '#d71920', '#007a3d', '#f8fafc', '#111827', '#d71920', '#111827'],
          ['por_avs', 'Aves du Nord', 'ADN', 67, '#d71920', '#f8fafc', '#f8fafc', '#111827', '#facc15', '#111827'],
        ].map(makeClub),
      },
      2: {
        name: 'Liga 2', promote: 2, playoff: 1, relegate: 3, euroCL: 0, euroEL: 0, euroConf: 0,
        clubs: [
          ['por_viz', 'Reine de Vizela', 'RDV', 66, '#0057b8', '#facc15', '#0057b8', '#f8fafc', '#0057b8', '#0057b8'],
          ['por_chv', 'Vaillants de Chaves', 'VDC', 66, '#003399', '#d71920', '#003399', '#f8fafc', '#003399', '#003399'],
          ['por_mrt', 'Vert-Rouge de Madère', 'VRM', 65, '#007a3d', '#d71920', '#007a3d', '#f8fafc', '#007a3d', '#007a3d'],
          ['por_pfr', 'Castors de Paços', 'CDP', 65, '#facc15', '#007a3d', '#111827', '#111827', '#facc15', '#111827'],
          ['por_tdl', 'Vert-Jaune de Tondela', 'VJT', 65, '#facc15', '#007a3d', '#007a3d', '#111827', '#facc15', '#111827'],
          ['por_ptm', 'Noir-Blanc de Portimão', 'NBP', 65, '#111827', '#ffffff', '#111827', '#f8fafc', '#111827', '#111827'],
          ['por_tor', 'Torreense d\'Ouest', 'TDO', 63, '#b91c1c', '#003399', '#003399', '#f8fafc', '#b91c1c', '#b91c1c'],
          ['por_lei', 'Château de Leiria', 'CDL', 63, '#f8fafc', '#d71920', '#f8fafc', '#111827', '#d71920', '#111827'],
          ['por_vsm', 'Viseu Académique', 'VSA', 62, '#111827', '#facc15', '#111827', '#f8fafc', '#111827', '#111827'],
          ['por_pnf', 'Rouge-Noir de Penafiel', 'RNP', 62, '#d71920', '#111827', '#111827', '#f8fafc', '#d71920', '#111827'],
          ['por_mfr', 'Couvent de Mafra', 'CDM', 62, '#facc15', '#007a3d', '#007a3d', '#111827', '#facc15', '#111827'],
          ['por_fei', 'Bleus de Feira', 'BDF', 62, '#0057b8', '#f8fafc', '#0057b8', '#f8fafc', '#0057b8', '#0057b8'],
          ['por_lxs', 'Mer de Leixões', 'MDL', 62, '#d71920', '#f8fafc', '#f8fafc', '#111827', '#d71920', '#111827'],
          ['por_olv', 'Oliveira du Nord', 'ODN', 61, '#003399', '#f8fafc', '#003399', '#f8fafc', '#003399', '#003399'],
          ['por_alv', 'Alverca du Tage', 'ADT', 61, '#d71920', '#003399', '#003399', '#f8fafc', '#d71920', '#d71920'],
          ['por_flt', 'Felgueiras Bleu', 'FGB', 60, '#0033a0', '#f8fafc', '#0033a0', '#f8fafc', '#0033a0', '#0033a0'],
          ['por_slb2', 'Réserve de Lisbonne', 'RDL', 61, '#e60012', '#f8fafc', '#f8fafc', '#111827', '#e60012', '#111827'],
          ['por_fcp2', 'Réserve du Douro', 'RDD2', 61, '#0038a8', '#f8fafc', '#0038a8', '#facc15', '#0038a8', '#0038a8'],
        ].map(makeClub),
      },
    },
  },
};

// Nettoyer le marqueur temporaire
delete COUNTRIES.ITA_PLACEHOLDER;

// Noms typés par pays pour la génération de joueurs 100% fictifs
export const NAME_POOLS = {
  FRA: {
    first: ['Lucas','Mathis','Théo','Enzo','Hugo','Léo','Raphaël','Nolan','Kylian','Malo','Sacha','Ibrahim','Yanis','Amine','Sofiane','Benoît','Clément','Maxime','Rémi','Axel','Dorian','Gaël','Corentin','Julien','Romain','Bastien'],
    last:  ['Morel','Laurent','Simon','Lefèvre','Roux','Garnier','Fournier','Girard','Mercier','Blanc','Faure','Renard','Robin','Benoît','Marchand','Perrin','Gauthier','Chevalier','Diallo','Toure','Bamba','Kone','Benali','Haddad','Lemaire','Vidal'],
  },
  ENG: {
    first: ['Jack','Harry','Oliver','George','Charlie','Leo','Noah','Alfie','Ethan','Callumm','Mason','Ben','Owen','Harvey','Declan','Jude','Callum','Toby','Sam','Liam','Kyle','Nathan','Aaron','Marcus','Reece','Jordan'],
    last:  ['Bennett','Carter','Turner','Walker','Cooper','Ward','Hughes','Price','Clarke','Baker','Gray','Shaw','Fletcher','Hayes','Barker','Pearce','Cole','Reid','Dawson','Brooks','Foster','Palmer','Powell','Watts','Dean','Cross'],
  },
  ESP: {
    first: ['Mateo','Lucas','Hugo','Pablo','Diego','Álvaro','Iker','Mario','Sergio','Javier','Adrián','Dani','Gorka','Unai','Aitor','Brais','Pau','Marc','Arnau','Oriol','Nicolás','Rubén','Raúl','Mikel','Carlos','Héctor'],
    last:  ['Navarro','Ortega','Delgado','Romero','Serrano','Iglesias','Molina','Castro','Morales','Rubio','Vega','Mendoza','Suárez','Prieto','Gallego','Lozano','Vargas','Méndez','Salas','Herrero','Fuentes','Cano','Pardo','Bravo','Roca','Bellido'],
  },
  ITA: {
    first: ['Lorenzo','Matteo','Federico','Marco','Simone','Davide','Alessandro','Niccolò','Giacomo','Tommaso','Filippo','Gabriele','Edoardo','Luca','Andrea','Mattia','Samuele','Pietro','Riccardo','Stefano','Claudio','Dario','Fabio','Nicola'],
    last:  ['Conti','Rinaldi','Gallo','Ferraro','Fontana','Moretti','Lombardi','Marino','Greco','Barbieri','Santoro','Caruso','Colombo','De Luca','Mancini','Rizzi','Vitale','Pellegrini','Sartori','Monti','Bianco','Serra','Palumbo','Ferri'],
  },
  GER: {
    first: ['Jonas','Lukas','Felix','Leon','Maximilian','Julian','Florian','Tim','Niclas','Tobias','Jan','Finn','Moritz','Dominik','Pascal','Erik','Kilian','Bastian','Lennart','Marcel','Stefan','Timo','Philipp','Henrik'],
    last:  ['Weber','Wagner','Becker','Hoffmann','Schäfer','Koch','Bauer','Richter','Klein','Wolf','Neumann','Schwarz','Zimmermann','Braun','Krüger','Hartmann','Lange','Schmitt','Werner','Schmitz','Krause','Meier','Lehmann','Köhler'],
  },
  NED: {
    first: ['Daan','Sem','Luuk','Milan','Bram','Thijs','Sven','Jurre','Lars','Niels','Jesse','Stijn','Teun','Mees','Koen','Gijs','Rens','Bart','Wout','Ties','Joep','Freek','Cas','Mats'],
    last:  ['De Vries','Bakker','Visser','Smit','Meijer','De Boer','Mulder','De Groot','Bos','Vos','Peters','Hendriks','Van Dijk','Dekker','Brouwer','De Wit','Dijkstra','Smits','De Graaf','Van der Meer','Kok','Jacobs','Vermeer','Kuipers'],
  },
  POR: {
    first: ['Diogo','Tiago','Rúben','João','Gonçalo','Nuno','Rafael','André','Tomás','Bernardo','Vasco','Pedro','Duarte','Francisco','Miguel','Afonso','Rodrigo','Fábio','Hélder','Simão','Dinis','Inácio','Rui','Martim'],
    last:  ['Ferreira','Pereira','Oliveira','Costa','Rodrigues','Martins','Sousa','Fernandes','Gonçalves','Gomes','Lopes','Marques','Alves','Almeida','Ribeiro','Pinto','Carvalho','Teixeira','Moreira','Correia','Mendes','Nunes','Soares','Vieira'],
  },
};

export function getLeagueMeta(countryId, div) {
  return COUNTRIES[countryId]?.divisions?.[div] || null;
}

export function getAllClubsFlat() {
  const out = [];
  for (const cid of COUNTRY_ORDER) {
    for (const div of [1, 2]) {
      for (const c of COUNTRIES[cid].divisions[div].clubs) {
        out.push({ ...c, country: cid, div });
      }
    }
  }
  return out;
}
