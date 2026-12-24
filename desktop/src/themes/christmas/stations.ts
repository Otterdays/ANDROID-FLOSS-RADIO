import type { Stations } from '../theme';

const has = (r: RegExp) => (_: unknown, text: string) => r.test(text);

export const stations: Stations = {
  words: ['christmas', 'xmas', 'x-mas', 'weihnacht', 'navidad', 'noel', 'noël', 'joulu', 'kerstradio', 'kolęd', 'koled', 'natale', 'carols'],
  tags: ['christmas', 'xmas', 'weihnacht', 'navidad', 'holiday'],
  skip: /christian|gospel|religio|ministr|communit|news|misc|variety|educational|talk/i,
  moods: [
    { name: 'On the FM', test: (s) => !!s.via && s.lat != null },
    { name: 'No commercials', test: has(/commercial.free|sin comerciales/i) },
    { name: 'Classics', test: has(/classics?\b|oldies|vintage|golden|crooner|standards|retro|\b[4-7]0s/i) },
    { name: 'Carols', test: has(/carol|choir|\bchor|classical|klassi|sacred|hymn|kol[eę]d|traditional/i) },
    { name: 'Cozy & jazz', test: has(/jazz|lounge|swing|chill|smooth|easy listening|piano|instrumental|peaceful|a[ck]ustik|acoustic|fireplace|soft/i) },
    { name: 'Pop & party', test: has(/\bpop\b|dance|disco|party|top 40|\bdj\b/i) },
    { name: 'Rock & metal', test: has(/(?<!soft |lite |light )\brock\b|rockin|metal|punk/i) },
    { name: 'Country', test: has(/(?<!low)country|\bfolk|nashville|bluegrass|americana/i) },
    { name: 'R&B & soul', test: has(/r ?& ?b\b|\brnb\b|\bsoul|motown|hip.?hop|urban/i) },
    { name: 'Kids', test: has(/\bkids?\b|child|disney|infantil|kinder|santa/i) },
    { name: 'Navidad', test: has(/navid|villancico|spanish|latin/i) },
    { name: 'Offbeat', test: has(/krampus|yule log|novelty|ghost|comedy|funny|old.time radio|halloween|metal|punk|\bai\b/i) },
    { name: 'Worldwide', test: (s) => !!s.country && s.country !== 'US' },
  ],
};
