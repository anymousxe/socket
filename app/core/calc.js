// A small recursive descent calculator and unit converter. No eval, no Function.

const MAX_LENGTH = 200;
const CONSTANTS = { pi: Math.PI, 'π': Math.PI, e: Math.E };
const FUNCTIONS = {
  sqrt: Math.sqrt, '√': Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  ln: Math.log, log: Math.log10, sin: Math.sin, cos: Math.cos, tan: Math.tan,
};
const has = (object, key) => Object.hasOwn(object, key);

function tokenize(text) {
  const number = /(?:(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/y;
  const other = /\*\*|[-+*/^%()×÷−]|[a-z]+|π|√/y;
  const space = /\s+/y;
  const tokens = [];
  let at = 0;
  while (at < text.length) {
    space.lastIndex = number.lastIndex = other.lastIndex = at;
    let m;
    if (space.test(text)) {
      at = space.lastIndex;
    } else if ((m = number.exec(text))) {
      tokens.push(Number(m[0].replace(/,/g, '')));
      at = number.lastIndex;
    } else if ((m = other.exec(text))) {
      const t = m[0];
      tokens.push(t === '×' || t === 'x' || t === 'of' ? '*' : t === '÷' ? '/' : t === '−' ? '-' : t === '**' ? '^' : t);
      at = other.lastIndex;
    } else {
      return null;
    }
  }
  return tokens;
}

/** { value, ops } where ops counts the operations performed, or null when the text is not arithmetic. */
export function evaluate(text) {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) return null;
  const tokens = tokenize(text.trim().replace(/=$/, '').toLowerCase());
  if (!tokens || !tokens.length) return null;

  let i = 0;
  let ops = 0;
  const fail = () => { throw new SyntaxError('not arithmetic'); };
  const startsValue = (t) => typeof t === 'number' || t === '(' || (typeof t === 'string' && (has(CONSTANTS, t) || has(FUNCTIONS, t)));

  function expression() {
    let { v } = term();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const sign = tokens[i++] === '+' ? 1 : -1;
      const right = term();
      ops++;
      // "200 + 10%" means ten percent of 200, as on a pocket calculator.
      v += sign * (right.percent ? v * right.v : right.v);
    }
    return v;
  }

  function term() {
    let left = unary();
    for (;;) {
      const t = tokens[i];
      let v;
      if (t === '*' || t === '/' || t === '%' || t === 'mod') {
        i++;
        const right = unary().v;
        v = t === '*' ? left.v * right : t === '/' ? left.v / right : left.v % right;
      } else if (t !== 'e' && typeof t !== 'number' && startsValue(t)) {
        v = left.v * unary().v; // 2(3+4), 2pi
      } else {
        return left;
      }
      ops++;
      left = { v, percent: false };
    }
  }

  function unary() {
    if (tokens[i] === '-' || tokens[i] === '+') {
      const sign = tokens[i++] === '-' ? -1 : 1;
      const inner = unary();
      return { v: sign * inner.v, percent: inner.percent };
    }
    return power();
  }

  function power() {
    let v = primary();
    if (tokens[i] === '^') {
      i++;
      v = v ** unary().v;
      ops++;
    }
    // A % with nothing to divide by is a percentage, otherwise it is the remainder operator.
    if (tokens[i] === '%' && !startsValue(tokens[i + 1])) {
      i++;
      ops++;
      return { v: v / 100, percent: true };
    }
    return { v, percent: false };
  }

  function primary() {
    const t = tokens[i++];
    if (typeof t === 'number') return t;
    if (t === '(') {
      const v = expression();
      if (tokens[i++] !== ')') fail();
      return v;
    }
    if (typeof t === 'string' && has(CONSTANTS, t)) return CONSTANTS[t];
    if (typeof t === 'string' && has(FUNCTIONS, t)) {
      ops++;
      return FUNCTIONS[t](power().v);
    }
    return fail();
  }

  try {
    const value = expression();
    if (i !== tokens.length || !Number.isFinite(value)) return null;
    return { value: Number(value.toPrecision(14)) || 0, ops };
  } catch {
    return null;
  }
}

export function calc(text) {
  return evaluate(text)?.value ?? null;
}

const UNITS = new Map();
function unit(dimension, factor, symbol, ...aliases) {
  for (const name of [symbol, ...aliases]) UNITS.set(name.toLowerCase(), { dimension, factor, symbol });
}
unit('length', 0.001, 'mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres');
unit('length', 0.01, 'cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres');
unit('length', 1, 'm', 'meter', 'meters', 'metre', 'metres');
unit('length', 1000, 'km', 'kilometer', 'kilometers', 'kilometre', 'kilometres');
unit('length', 0.0254, 'in', 'inch', 'inches');
unit('length', 0.3048, 'ft', 'foot', 'feet');
unit('length', 0.9144, 'yd', 'yard', 'yards');
unit('length', 1609.344, 'mi', 'mile', 'miles');
unit('length', 1852, 'nmi');
unit('mass', 0.000001, 'mg');
unit('mass', 0.001, 'g', 'gram', 'grams');
unit('mass', 1, 'kg', 'kilo', 'kilos', 'kilogram', 'kilograms');
unit('mass', 1000, 't', 'tonne', 'tonnes');
unit('mass', 0.028349523125, 'oz', 'ounce', 'ounces');
unit('mass', 0.45359237, 'lb', 'lbs', 'pound', 'pounds');
unit('mass', 6.35029318, 'st', 'stone');
unit('volume', 0.001, 'ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres');
unit('volume', 1, 'l', 'liter', 'liters', 'litre', 'litres');
unit('volume', 0.00492892159375, 'tsp', 'teaspoon', 'teaspoons');
unit('volume', 0.01478676478125, 'tbsp', 'tablespoon', 'tablespoons');
unit('volume', 0.0295735295625, 'floz', 'fl oz');
unit('volume', 0.2365882365, 'cup', 'cups');
unit('volume', 0.473176473, 'pt', 'pint', 'pints');
unit('volume', 0.946352946, 'qt', 'quart', 'quarts');
unit('volume', 3.785411784, 'gal', 'gallon', 'gallons');
unit('speed', 1 / 3.6, 'km/h', 'kmh', 'kph');
unit('speed', 0.44704, 'mph');
unit('speed', 1, 'm/s');
unit('speed', 0.514444444444, 'kn', 'knot', 'knots');
unit('data', 1, 'B', 'byte', 'bytes');
unit('data', 1e3, 'KB');
unit('data', 1e6, 'MB');
unit('data', 1e9, 'GB');
unit('data', 1e12, 'TB');
unit('data', 1024, 'KiB');
unit('data', 1024 ** 2, 'MiB');
unit('data', 1024 ** 3, 'GiB');
unit('data', 1024 ** 4, 'TiB');
unit('time', 0.001, 'ms');
unit('time', 1, 's', 'sec', 'secs', 'second', 'seconds');
unit('time', 60, 'min', 'mins', 'minute', 'minutes');
unit('time', 3600, 'h', 'hr', 'hrs', 'hour', 'hours');
unit('time', 86400, 'days', 'd', 'day');
unit('time', 604800, 'weeks', 'wk', 'week');
unit('temperature', 1, '°C', 'c', 'celsius');
unit('temperature', 1, '°F', 'f', 'fahrenheit');
unit('temperature', 1, 'K', 'kelvin');

const toKelvin = { '°C': (v) => v + 273.15, '°F': (v) => (v + 459.67) / 1.8, K: (v) => v };
const fromKelvin = { '°C': (v) => v - 273.15, '°F': (v) => v * 1.8 - 459.67, K: (v) => v };

/** "10 km to mi" -> { value, from, to, amount }, or null. */
export function convert(text) {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) return null;
  const m = /^(-?[\d,]*\.?\d+) ?([a-z°/ ]+?) +(?:to|in|into|as) +([a-z°/ ]+)$/i.exec(text.trim().replace(/\s+/g, ' '));
  if (!m) return null;
  const amount = Number(m[1].replace(/,/g, ''));
  const from = UNITS.get(m[2].toLowerCase());
  const to = UNITS.get(m[3].toLowerCase());
  if (!from || !to || from.dimension !== to.dimension || !Number.isFinite(amount)) return null;
  const raw = from.dimension === 'temperature'
    ? fromKelvin[to.symbol](toKelvin[from.symbol](amount))
    : (amount * from.factor) / to.factor;
  if (!Number.isFinite(raw)) return null;
  return { amount, value: Number(raw.toPrecision(6)) || 0, from: from.symbol, to: to.symbol };
}
