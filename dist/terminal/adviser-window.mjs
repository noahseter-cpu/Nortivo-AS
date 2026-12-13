// The selector sets the simulation clock. Catch common explicit exit requests
// that disagree with it. A question about prior candles need not set an exit.
const toClose=/\b(?:at|by|until|till|to|through) (?:the )?(?:market )?close\b|\b(?:ved|til|innen) børsslutt\b/;
const durations=/\b(?:(in|after|next|hold for|hold it for|om|etter|neste|holde i) )?(half an?|en halv|halvannen|an?|one|en|én|two|to|\d+(?:[.,]\d+)?) ?(hours?|hrs?|h|minutes?|mins?|m|trading sessions?|sessions?|trading days?|days?|d|timer?|minutt(?:er)?|børsdag(?:er)?|dag(?:er)?)\b(?: (later|from now|senere|fra nå))?/gu;
const amounts={'half a':.5,'half an':.5,'en halv':.5,halvannen:1.5,a:1,an:1,one:1,en:1,'én':1,two:2,to:2};
export function windowConflict(question,horizon){
  const text=question.normalize('NFKC').toLowerCase().replace(/\s+/g,' ')
    .replace(/\bnext hour\b/g,'next one hour').replace(/\bneste time\b/g,'neste en time');
  if(toClose.test(text)&&horizon!=='close')return true;
  for(const [,prefix,quantity,unit,suffix] of text.matchAll(durations)){
    if(!prefix&&!suffix)continue;
    const count=amounts[quantity]??Number(quantity.replace(',','.'));
    const minutes=/^(?:h|time)/.test(unit)?60*count:count;
    const duration=/^(?:d|trading|session|børs)/.test(unit)?count+'d':minutes+'m';
    if(duration!==horizon)return true;
  }
  return false;
}
