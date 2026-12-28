/**
 * The elements: symbol, name, standard atomic weight (for elements without stable isotopes the
 * mass number of the longest lived), group (0 for the lanthanides and actinides) and period,
 * covalent radius (Cordero and others, 2008) and van der Waals radius (Alvarez, 2013) in
 * angstroms, density in g/cm³ (gases at room temperature), melting and boiling points in kelvin at
 * ordinary pressure, electronegativity (Pauling), and the colour atoms of it are drawn in (Jmol).
 * A 0 stands for a figure nobody has measured.
 *
 * Gathered from the mendeleev package (MIT, © Lukasz Mentel) and the periodictable package
 * (public domain), checked against each other.
 */
const TABLE = `
H Hydrogen 1.008 1 1 0.31 1.2 8.2e-05 13.99 20.27 2.2 ffffff
He Helium 4.002602 18 1 0.28 1.43 0.000164 0 4.22 0 d9ffff
Li Lithium 6.94 1 2 1.28 2.12 0.534 453.65 1615.15 0.98 cc80ff
Be Beryllium 9.0121831 2 2 0.96 1.98 1.85 1560.15 2741.15 1.57 c2ff00
B Boron 10.81 13 2 0.84 1.91 2.34 2350.15 4273.15 2.04 ffb5b5
C Carbon 12.011 14 2 0.76 1.77 2.2 0 4098.15 2.55 909090
N Nitrogen 14.007 15 2 0.71 1.66 0.001145 63.15 77.35 3.04 3050f8
O Oxygen 15.999 16 2 0.66 1.5 0.001308 54.36 90.19 3.44 ff0d0d
F Fluorine 18.9984032 17 2 0.57 1.46 0.001553 53.48 85.04 3.98 90e050
Ne Neon 20.1797 18 2 0.58 1.58 0.000825 24.56 27.1 0 b3e3f5
Na Sodium 22.9897693 1 3 1.66 2.5 0.97 370.94 1156.09 0.93 ab5cf2
Mg Magnesium 24.305 2 3 1.41 2.51 1.74 923.15 1363.15 1.31 8aff00
Al Aluminium 26.9815385 13 3 1.21 2.25 2.7 933.47 2792.15 1.61 bfa6a6
Si Silicon 28.085 14 3 1.11 2.19 2.3296 1687.15 3538.15 1.9 f0c8a0
P Phosphorus 30.973762 15 3 1.07 1.9 1.823 317.3 553.65 2.19 ff8000
S Sulfur 32.06 16 3 1.05 1.89 2.07 388.36 717.76 2.58 ffff30
Cl Chlorine 35.45 17 3 1.02 1.82 0.002898 171.65 239.11 3.16 1ff01f
Ar Argon 39.948 18 3 1.06 1.94 0.001633 83.81 87.3 0 80d1e3
K Potassium 39.0983 1 4 2.03 2.73 0.89 336.65 1032.15 0.82 8f40d4
Ca Calcium 40.078 2 4 1.76 2.62 1.54 1115.15 1757.15 1 3dff00
Sc Scandium 44.955908 3 4 1.7 2.58 2.99 1814.15 3109.15 1.36 e6e6e6
Ti Titanium 47.867 4 4 1.6 2.46 4.506 1943.15 3560.15 1.54 bfc2c7
V Vanadium 50.9415 5 4 1.53 2.42 6 2183.15 3680.15 1.63 a6a6ab
Cr Chromium 51.9961 6 4 1.39 2.45 7.15 2180.15 2944.15 1.66 8a99c7
Mn Manganese 54.938044 7 4 1.39 2.45 7.3 1519.15 2334.15 1.55 9c7ac7
Fe Iron 55.845 8 4 1.32 2.44 7.87 1811.15 3134.15 1.83 e06633
Co Cobalt 58.933194 9 4 1.26 2.4 8.86 1768.15 3200.15 1.88 f090a0
Ni Nickel 58.6934 10 4 1.24 2.4 8.9 1728.15 3186.15 1.91 50d050
Cu Copper 63.546 11 4 1.32 2.38 8.96 1357.77 2833.15 1.9 c88033
Zn Zinc 65.38 12 4 1.22 2.39 7.134 692.68 1180.15 1.65 7d80b0
Ga Gallium 69.723 13 4 1.22 2.32 5.91 302.91 2502.15 1.81 c28f8f
Ge Germanium 72.63 14 4 1.2 2.29 5.3234 1211.4 3106.15 2.01 668f8f
As Arsenic 74.921595 15 4 1.19 1.88 5.75 1090.15 889.15 2.18 bd80e3
Se Selenium 78.971 16 4 1.2 1.82 4.809 493.95 958.15 2.55 ffa100
Br Bromine 79.904 17 4 1.2 1.86 3.1028 265.95 331.95 2.96 a62929
Kr Krypton 83.798 18 4 1.16 2.07 0.003425 115.78 119.73 0 5cb8d1
Rb Rubidium 85.4678 1 5 2.2 3.21 1.53 312.45 961.15 0.82 702eb0
Sr Strontium 87.62 2 5 1.95 2.84 2.64 1050.15 1650.15 0.95 00ff00
Y Yttrium 88.90584 3 5 1.9 2.75 4.47 1795.15 3618.15 1.22 94ffff
Zr Zirconium 91.224 4 5 1.75 2.52 6.52 2127.15 4679.15 1.33 94e0e0
Nb Niobium 92.90637 5 5 1.64 2.56 8.57 2750.15 5014.15 1.6 73c2c9
Mo Molybdenum 95.95 6 5 1.54 2.45 10.2 2895.15 4912.15 2.16 54b5b5
Tc Technetium 97.90721 7 5 1.47 2.44 11 2430.15 4535.15 2.1 3b9e9e
Ru Ruthenium 101.07 8 5 1.46 2.46 12.1 2606.15 4420.15 2.2 248f8f
Rh Rhodium 102.9055 9 5 1.42 2.44 12.4 2236.15 3968.15 2.28 0a7d8c
Pd Palladium 106.42 10 5 1.39 2.15 12 1827.95 3236.15 2.2 006985
Ag Silver 107.8682 11 5 1.45 2.53 10.5 1234.93 2435.15 1.93 c0c0c0
Cd Cadmium 112.414 12 5 1.44 2.49 8.69 594.22 1040.15 1.69 ffd98f
In Indium 114.818 13 5 1.42 2.43 7.31 429.75 2300.15 1.78 a67573
Sn Tin 118.71 14 5 1.39 2.42 7.287 505.08 2859.15 1.96 668080
Sb Antimony 121.76 15 5 1.39 2.47 6.68 903.78 1860.15 2.05 9e63b5
Te Tellurium 127.6 16 5 1.38 1.99 6.232 722.66 1261.15 2.1 d47a00
I Iodine 126.90447 17 5 1.39 2.04 4.933 386.85 457.55 2.66 940094
Xe Xenon 131.293 18 5 1.4 2.28 0.005366 161.4 165.05 2.6 429eb0
Cs Caesium 132.905452 1 6 0.76 3.48 1.873 301.65 944.15 0.79 57178f
Ba Barium 137.327 2 6 2.15 3.03 3.62 1000.15 2118.15 0.89 00c900
La Lanthanum 138.90547 3 6 2.07 2.98 6.15 1193.15 3737.15 1.1 70d4ff
Ce Cerium 140.116 0 6 2.04 2.88 6.77 1072.15 3716.15 1.12 ffffc7
Pr Praseodymium 140.90766 0 6 2.03 2.92 6.773 1204.15 3793.15 1.13 d9ffc7
Nd Neodymium 144.242 0 6 2.01 2.95 7.01 1289.15 3347.15 1.14 c7ffc7
Pm Promethium 144.91276 0 6 1.99 0 7.26 1315.15 0 0 a3ffc7
Sm Samarium 150.36 0 6 1.98 2.9 7.52 1345.15 2067.15 1.17 8fffc7
Eu Europium 151.964 0 6 1.98 2.87 5.24 1095.15 1802.15 0 61ffc7
Gd Gadolinium 157.25 0 6 1.96 2.83 7.9 1586.15 3546.15 1.2 45ffc7
Tb Terbium 158.92535 0 6 1.94 2.79 8.23 1632.15 3503.15 0 30ffc7
Dy Dysprosium 162.5 0 6 1.92 2.87 8.55 1685.15 2840.15 1.22 1fffc7
Ho Holmium 164.93033 0 6 1.92 2.81 8.8 1745.15 2973.15 1.23 00ff9c
Er Erbium 167.259 0 6 1.89 2.83 9.07 1802.15 3141.15 1.24 00e675
Tm Thulium 168.93422 0 6 1.9 2.79 9.321 1818.15 2223.15 1.25 00d452
Yb Ytterbium 173.045 0 6 1.87 2.8 6.9 1097.15 1469.15 0 00bf38
Lu Lutetium 174.9668 0 6 1.87 2.74 9.84 1936.15 3675.15 1 00ab24
Hf Hafnium 178.49 4 6 1.75 2.63 13.3 2506.15 4873.15 1.3 4dc2ff
Ta Tantalum 180.94788 5 6 1.7 2.53 16.4 3290.15 5728.15 1.5 4da6ff
W Tungsten 183.84 6 6 1.62 2.57 19.3 3687.15 5828.15 1.7 2194d6
Re Rhenium 186.207 7 6 1.51 2.49 20.8 3458.15 5863.15 1.9 267dab
Os Osmium 190.23 8 6 1.44 2.48 22.587 3306.15 5281.15 2.2 266696
Ir Iridium 192.217 9 6 1.41 2.41 22.562 2719.15 4701.15 2.2 175487
Pt Platinum 195.084 10 6 1.36 2.29 21.5 2041.35 4098.15 2.2 d0d0e0
Au Gold 196.966569 11 6 1.36 2.32 19.3 1337.33 3109.15 2.4 ffd123
Hg Mercury 200.592 12 6 1.32 2.45 13.534 234.32 629.77 1.9 b8b8d0
Tl Thallium 204.38 13 6 1.45 2.47 11.8 577.15 1746.15 1.8 a6544d
Pb Lead 207.2 14 6 1.46 2.6 11.3 600.61 2022.15 1.8 575961
Bi Bismuth 208.9804 15 6 1.48 2.54 9.79 544.55 1837.15 1.9 9e4fb5
Po Polonium 209 16 6 1.4 0 9.2 527.15 1235.15 2 ab5c00
At Astatine 210 17 6 1.5 0 7 575.15 0 2.2 754f45
Rn Radon 222 18 6 1.5 2.4 0.009074 202.15 211.45 0 428296
Fr Francium 223 1 7 2.6 0 1.87 294.15 0 0.7 420066
Ra Radium 226 2 7 2.21 0 5 969.15 0 0.9 007d00
Ac Actinium 227 3 7 2.15 2.8 10 1323.15 3473.15 1.1 70abfa
Th Thorium 232.0377 0 7 2.06 2.93 11.7 2023.15 5058.15 1.3 00baff
Pa Protactinium 231.03588 0 7 2 2.88 15.4 1845.15 0 1.5 00a1ff
U Uranium 238.02891 0 7 1.96 2.71 19.1 1408.15 4404.15 1.7 008fff
Np Neptunium 237 0 7 1.9 2.82 20.2 917.15 0 1.3 0080ff
Pu Plutonium 244 0 7 1.87 2.81 19.7 913.15 3501.15 1.3 006bff
Am Americium 243 0 7 1.8 2.83 12 1449.15 0 0 545cf2
Cm Curium 247 0 7 1.69 3.05 13.51 1618.15 0 0 785ce3
Bk Berkelium 247 0 7 0 3.4 14.78 1259.15 0 0 8a4fe3
Cf Californium 251 0 7 0 3.05 15.1 1173.15 0 0 a136d4
Es Einsteinium 252 0 7 0 2.7 8.84 1133.15 0 0 b31fd4
Fm Fermium 257 0 7 0 0 0 1800.15 0 0 b31fba
Md Mendelevium 258 0 7 0 0 0 1100.15 0 0 b30da6
No Nobelium 259 0 7 0 0 0 1100.15 0 0 bd0d87
Lr Lawrencium 262 0 7 0 0 0 1900.15 0 0 c70066
Rf Rutherfordium 267 4 7 0 0 0 0 0 0 cc0059
Db Dubnium 268 5 7 0 0 0 0 0 0 d1004f
Sg Seaborgium 271 6 7 0 0 0 0 0 0 d90045
Bh Bohrium 274 7 7 0 0 0 0 0 0 e00038
Hs Hassium 269 8 7 0 0 0 0 0 0 e6002e
Mt Meitnerium 276 9 7 0 0 0 0 0 0 eb0026
Ds Darmstadtium 281 10 7 0 0 0 0 0 0 808080
Rg Roentgenium 281 11 7 0 0 0 0 0 0 808080
Cn Copernicium 285 12 7 0 0 0 0 0 0 808080
Nh Nihonium 286 13 7 0 0 0 0 0 0 808080
Fl Flerovium 289 14 7 0 0 0 0 0 0 808080
Mc Moscovium 288 15 7 0 0 0 0 0 0 808080
Lv Livermorium 293 16 7 0 0 0 0 0 0 808080
Ts Tennessine 294 17 7 0 0 0 0 0 0 808080
Og Oganesson 294 18 7 0 0 0 0 0 0 808080
`;

export interface Element {
  readonly number: number;
  readonly symbol: string;
  readonly name: string;
  readonly weight: number;
  readonly group: number;
  readonly period: number;
  readonly covalent: number;
  readonly vdw: number;
  readonly density: number;
  readonly melts: number;
  readonly boils: number;
  readonly electronegativity: number;
  readonly colour: string;
}

export const ELEMENTS: readonly Element[] = TABLE.trim()
  .split('\n')
  .map((line, i) => {
    const [symbol, name, ...rest] = line.split(' ') as [string, string, ...string[]];
    const [weight, group, period, covalent, vdw, density, melts, boils, electronegativity] = rest.slice(0, 9).map(Number) as [number, number, number, number, number, number, number, number, number];
    return { number: i + 1, symbol, name, weight, group, period, covalent, vdw, density, melts, boils, electronegativity, colour: `#${rest[9]}` };
  });

/** An element by its symbol, its name or its number. */
export function elementOf(what: string): Element | undefined {
  const t = what.trim().toLowerCase();
  if (/^\d+$/.test(t)) return ELEMENTS[Number(t) - 1];
  return (
    ELEMENTS.find((e) => e.symbol.toLowerCase() === t || e.name.toLowerCase() === t) ?? (t === 'aluminum' ? ELEMENTS[12] : t === 'sulphur' ? ELEMENTS[15] : t === 'cesium' ? ELEMENTS[54] : undefined)
  );
}
