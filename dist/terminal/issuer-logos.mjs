// Identifying marks are local and fetched only for visible companies.
// The allowlist comes from the existing company index and available assets.
// Never construct an image request from an arbitrary search result.
const compact=new Set('aapl tsla nvda msft amzn googl meta nflx amd stt ma avgo pltr'.split(' '));
const png=new Set(`__nortivo_device__con 0700-hk 2330-tw 6758-t 7203-t 9988-hk aami aat abm acad acgl achc aciw acm acmr adam adc adea adma
adus aesi afg afl agnc agnt ago agx agys ahco ahr air ait aiz ajg akr alg alhc
alks alle alrm am amg amh amn amph amrx amtm ande anip aort aosl apam apg aple apog
app appf ar arcb are ares arlo aroc arqt arr arwr asml-as aso aste asth aten atmu atr
atrc avav avnt avpt avtr awi awr ax axta axti azn-l azo azta azz banc banr bc bcpc
bdc ben bf-b bfam bfh bfs bgc bhe biib bill bku bl bldr blkb bmi bnl boot br
brc brkr bro brx btsg bxmt bxp cag cake calm calx caly carg cash cava cboe cbu ccs
cde cdp ceg celh cent cenx cert cffn chco chd che chef chrd chwy ci cien cinf clh
clsk cmg cms cnh cnm cnmd cnr cnx cnxc cnxn coco cohu coke colb coll coo cor cort
cpay cpf cpk cprt cpt crbg crc crgy crk crs crsr csr csw ctre ctri cts ctsh cube
cubi curb cuz cvbf cvco cvi cvna cvsa cwen cxm cxt cytk czr dar dave dbd dbx dch
dci dcom ddog de dea deck dei dfh dfin dgii dgx dino diod dk dks dlx dmc dnow
doc dorm dov drh dri dt dtm duol dxcm dxpe dy eat ebc ecg ecpg efc efor eg
egbn egp ehc eig eix elf els eme emr enov ens ensg entg enva epac epc epr eprt
eqh eqt erie es ese esi esnt ess etr evtc exp exr extr eye ezpw fa faf fang
fbin fbk fbnc fbp fcf fcfs fcpt fcx fdxf fele ferg ffbc ffin ffiv fg fibk fico fitb
five fivn fix fizz flg flo fn fnb fnf form four fr frpt fslr ftdr ftre gbci gef
geo gff ghc giii gild gkos glpi gmed gnl gnrc go-us golf gpi gpk gpor grbk grdn gshd
gt gtes gtm gty gva gwre gxo hasi hayw hcc hci hcsg he hfwa hgv hig hims hiw
hli hlit hlne hmn homb hona hope hos hp hqy hr hri hrl hrmy hsba-l hsic hstm hth
htld hto hubg hwc hwkn hzn iart ibkr ibp ichr icui ida idcc iex iff iipr indb insp
insw inva invh invx iosp ipar ir irm irt ivt ivz jazz jbgs jbht jbss jbtm jjsf joe
jxn kex key keys kfy kgs kim klic kmi kn knf knsl kntk knx krc krg krmn krys
ktb ktos laz lbrt lcii len leu lfst lfus lgih lgnd lif lii lin lite livn lkfn lmat
lnc lnth loar lope lpg lqda lqdt lrn lscc ltc lth lvs lyv lz m maa manh mara
matx mbc mbgl mbin mc mco mcri md mdu medp mfp mgee mgm mgrc mgy mho midd mir
mksi mktx mli mlkn mlm mms mmsi mnst mog-a mp mpt mrcy mrp mrsh mrtn ms msex msgr
msm mtch mtdr mth mtrn mtus mtx mtz musa myrg mzti natl navi nbhc nbix nclh ne neog
nfg ngvt nhc nhi ni nic njr nly nmih nnn nog novo-b-co novt npk nsc nsit nsp nssc
ntnx ntrs ntst nvr nvst nvt nwn nx nxt oc odfl ofg ogs ohi oii oke oled olli
omcl onto opch opln ora osis osw ottr out pag pahc parr patk payc payo pb pdfs peb
peco pega pen peng pfbc pgny phin phm pi pii pipr pk pkg plab plmr plnt plus pnw
podd pool por powi powl ppc ppli pr prdo prg prim prk prks prlb prsu pru prva psmt
psn pten ptgx pwr pypl q qdel qnst qtwo r race-mi ral rba rbc rcus rddt rdn rdnt
rely res rex rexr reyn rezi rga rgen rhp rjf rmd rnr road rock rog roiv rrc rrr
rrx rs rsi run rushb rvty rxo ryan safe saft sah sap-de saro sbcf sbh sbra sbsi sbux
sci scsc sdgr sei sezl sfbs sfm sfnc shc sho shoo sig sigi site sitm sky skyw slg
slgn slm slvm sm smp smpl sn sols solv sono sphr spnt spsc srpt ssb ssd st staa
stag stba stc step stra strl stwd stz sui supn sxi sxt talo tbbk tdg tdw tfin tgls
tgtx thc tho thrm tln tmdx tmp tndm tnl tpc tpl trex trgp trmk trn trno trow trst
tru trup trv ttc tte-pa ttmi txnm txrh tyl ubsi ucb uctt udr ue ufcs ufpi ufpt uls
umbf unf unfi upbd usfd uslm usph uthr uti utl uvv vac vcel vcyt vgnt vicr vir vlto
vly vno vnom vnt voya vrts vrtx vsec vst vsts vtol vtr vvx wabc wafd wal wat way
wd wec wen wgo whd wina wing wk wkc wms wrb wrld ws wsc wsfs wsm wso wt
wtfc wts wtw www wynn xhr xncr xpel zbra zws dnb-ol eqnr-ol save-st aza-st ubsg-sw dbk-de ing-wa san-mc bbva-mc bnp-pa barc-l lloy-l nwg-l wise-l adyen-as xtb-wa plus-l`.split(/\s+/));
const svg=new Set(`a aa aal aaon aap abbv abcb abg abnb abt aci acls acn act adbe adi adm adnt
adp adsk adt aee aeis aeo aep agco aig ain akam alb algm algn algt alk all ally
alsn alv amat amcr ame amgn amkr amp amr amt an anet anf aon aos apa apd aph
apo aptv armk arw asb ash ati ato aub ava avt avy awk axon axp ayi ba bac
bah ball banf bax bbt bbwi bby bcc bco bdx be bg bhf bio bj bjri bke bkng
bkr blk bmrn bmy bny boh box brk-b bros bsx bsy btu burl bwa bwxt bx byd c
cacc caci cah car carr cart casy cat caty cb cbre cbrl cbsh cbt cc cci cck ccl
cdns cdw ce cf cfg cfr cg cgnx chdn chh chrw chtr cl clf clx cmc cmcsa cme
cmi cnc cnk cno cnp cns cof cohr coin colm cop cost coty cpb cpri cr crh cri
crl crm crox crus crvl crwd csco csgp csl csx ctas ctva cvlt cvs cvx cw cwk cwst
cwt cxw d dal dan dash dd dell dg dhi dhr dis dlb dlr dltr docn docs docu
dow dpz dte duk dva dvn dxc ebay echo ecl ed eeft efx el elan elv emn enph
enr eog epam eqix esab etn etsy evr evrg ew ewbc exc exe exel exls expd expe expo
f fast fcn fds fdx fe fhb fhi fhn fis fisv flex flr fls fmc fnd foxa foxf
frsh frt fss fti ftnt ftv ful fult fun g gap gatx gbx gd gddy ge gehc gen
gev ggg gis gl glw gm gme gntx gnw gpc gpn grmn gs gww h hae hafc hal
halo has hban hca hd hhh hii hl hlt hni hog hon hood hpe hpq hrb hst hsy
hubb hubs hum hurn hwm hxl ibm iboc ice idxx iesc ilmn incy ingm ingr intc intu ip
ipgp iqv irdm isrg it itri itt itw j jbl jblu jci jef jkhy jll jnj jpm kai
kalu kbh kbr kd kdp khc kkr klac kmb kmpr kmt kmx ko kop kr kss kwr l
lad lamr laur ldos lea leco lh lhx lkq lly lmt lnn lnt low lpx lrcx lstr lulu
lumn luv lw lyb lyft lzb man mar mas mat mcd mchp mck mdlz mdt met mhk mkc
mmi mmm mo moh morn mos mpc mpwr mrk mrna mrvl msa msci msi mtb mtd mtg mtn
mtsi mu mur mwa mxl nbtb ndaq ndsn nee nem neo neu nke noc nov now npo nrg
ntap ntct nue nwbi nwl nws nxpi nxst nyt o oge ogn oi okta oln omc on onb
orcl ori orly osk otis oxy ozk p panw path payx pbf pbh pbi pcar pcg pcty peg
penn pep pfe pfg pfgc pfs pg pgr ph pins pjt pld plxs pm pnc pnfp pnr post
ppg ppl prgo prgs pri psa psx ptc ptct pton pvh pzza qcom qlys rcl reg regn rf
rgld rh rhi rig ritm rkt rl rli rmbs rng rnst rok rol rop rost rpm rsg rtx
ryn sabr saia saic sam sanm sbac schl schw scl sedg seic sf sgi shak shw siri sjm
skt skyd slab slb smci smg smtc sna sndk sndr snex snps snx so son spg spgi spxc
sr sre ste stld stx sw swk swks swx syf syk syna syy t tap tdc tds tdy
tel tenb ter tex tfc tfx tgt thg tile tjx tko tkr tmo tmus tnc tol tost tpr
tr trip trmb tsco tsn tt ttd ttek ttwo twlo txn txt uaa ual uber ugi uhs ulta
unh unit unm unp ups upwk urbn uri usb v vc vctr veco veev vfc viav vici virt
vlo vmc vmi vmrk vrsk vrsn vrt vsat vsh vsnt vsxy vtrs vvv vyx vz wab wcc wday
wdc wdfc well wern wex wfc wh whr wlk wly wm wmb wmg wmt wor wpc wrby wsbc
wst wtrg wu wwd wy xel xom xpo xray xyl xyz yelp yeti you yum zbh zd zion
zts`.split(/\s+/));

// GOOG shares Alphabet's mark with GOOGL. SPY uses the State Street
// sponsor's mark. ADRs map to the same issuer's home-market listing.
const aliases=new Map(Object.entries({
  GOOG:'googl', SPY:'stt', CON:'__nortivo_device__con', 'BRK.A':'brk-b', 'BRK.B':'brk-b', 'BRK-A':'brk-b',
  'BF.B':'bf-b', 'MOG.A':'mog-a', GO:'go-us', ASML:'asml-as', TSM:'2330-tw',
  BABA:'9988-hk', TM:'7203-t', SONY:'6758-t', HSBC:'hsba-l', NVO:'novo-b-co', 'NOVO-B':'novo-b-co',
  SAP:'sap-de', AZN:'azn-l', RACE:'race-mi', TTE:'tte-pa', TCEHY:'0700-hk',
  SQ:'xyz', FB:'meta',
  DNB:'dnb-ol', 'DNB.OL':'dnb-ol', EQNR:'eqnr-ol', 'EQNR.OL':'eqnr-ol',
  SAVE:'save-st', 'SAVE.ST':'save-st', AZA:'aza-st', 'AZA.ST':'aza-st',
  UBS:'ubsg-sw', DB:'dbk-de', ING:'ing-wa', SAN:'san-mc', BBVA:'bbva-mc',
  BNP:'bnp-pa', BARC:'barc-l', LLOY:'lloy-l', NWG:'nwg-l', WISE:'wise-l',
  ADYEN:'adyen-as', XTB:'xtb-wa', PLUS:'plus-l',
}));

export function issuerGlyph(symbol) {
  if(typeof symbol!=='string')return '';
  const ticker=symbol.trim().toUpperCase();
  if(!/^[A-Z][A-Z0-9.\-]{0,14}$/.test(ticker))return '';
  if(ticker.includes('-') && !aliases.has(ticker) && !['BRK-B','BF-B','MOG-A'].includes(ticker))return '';
  const key=aliases.get(ticker) || ticker.toLowerCase();
  if(compact.has(key))return `<svg class="pt-symbol-icon pt-issuer-logo" viewBox="0 0 100 100" width="20" height="20" aria-hidden="true" focusable="false"><use href="/terminal/issuers/marks.svg#${key}"/></svg>`;
  const type=svg.has(key)?'svg':png.has(key)?'png':null;
  if(!type)return '';
  return `<img class="pt-symbol-icon pt-issuer-logo pt-issuer-archive" width="20" height="20" alt="" aria-hidden="true" decoding="async" loading="lazy" src="/market-edition/companies/${key}/logo.${type}">`;
}

// Self-contained vector coin emblems for all supported crypto pairs (0ms, zero network, CSP-safe).
const CRYPTO_MARKS={
  BTC:['#F7931A','<path fill="#fff" d="M21.2 14.3c.3-2-1.2-3.1-3.3-3.8l.7-2.7-1.7-.4-.7 2.6-1.3-.3.7-2.6-1.7-.4-.7 2.7-3.4-.8-.4 1.8s1.2.3 1.2.3c.7.2.8.6.8 1l-1.9 7.5c-.1.3-.4.7-1 .5l-1.2-.3-.8 1.9 3.2.8-.7 2.8 1.7.4.7-2.7 1.3.3-.7 2.7 1.7.4.7-2.8c2.8.5 5 .3 5.9-2.2.7-2.1 0-3.3-1.5-4.1 1.1-.3 1.9-1 2.1-2.5zm-3.8 5.2c-.5 2-4 .9-5.1.7l.9-3.7c1.1.3 4.7.8 4.2 3zm.5-5.3c-.5 1.8-3.4.9-4.3.7l.8-3.3c.9.2 4 .7 3.5 2.6z"/>'],
  ETH:['#627EEA','<path fill="#fff" fill-opacity=".65" d="M16 5.5v7.8l6.5 2.9L16 5.5z"/><path fill="#fff" d="M16 5.5L9.5 16.2l6.5-2.9V5.5z"/><path fill="#fff" fill-opacity=".65" d="M16 21.1v5.4l6.5-9-6.5 3.6z"/><path fill="#fff" d="M16 26.5v-5.4l-6.5-3.6 6.5 9z"/><path fill="#fff" fill-opacity=".35" d="M16 19.8l6.5-3.6L16 13.3v6.5z"/><path fill="#fff" fill-opacity=".8" d="M9.5 16.2l6.5 3.6v-6.5l-6.5 2.9z"/>'],
  SOL:['#131722','<path fill="#00FFA3" d="M9.8 20.6l2-2.2h12.4l-2 2.2H9.8z"/><path fill="#19E3B1" d="M9.8 11.4l2 2.2h12.4l-2-2.2H9.8z"/><path fill="#9945FF" d="M22.2 14.9H9.8l2 2.2h12.4l-2-2.2z"/>'],
  XRP:['#1E2634','<path fill="#fff" d="M9.2 9.4h2.5l4.3 4.4 4.3-4.4h2.5l-5.6 5.7c-.7.7-1.7.7-2.4 0L9.2 9.4zm13.6 13.2h-2.5L16 18.2l-4.3 4.4H9.2l5.6-5.7c.7-.7 1.7-.7 2.4 0l5.6 5.7z"/>'],
  ADA:['#0033AD','<g fill="#fff"><circle cx="16" cy="16" r="2.2"/><circle cx="16" cy="10.2" r="1.35"/><circle cx="16" cy="21.8" r="1.35"/><circle cx="11" cy="13.1" r="1.35"/><circle cx="21" cy="13.1" r="1.35"/><circle cx="11" cy="18.9" r="1.35"/><circle cx="21" cy="18.9" r="1.35"/><circle cx="16" cy="6.8" r=".85"/><circle cx="16" cy="25.2" r=".85"/><circle cx="8" cy="11.5" r=".85"/><circle cx="24" cy="11.5" r=".85"/><circle cx="8" cy="20.5" r=".85"/><circle cx="24" cy="20.5" r=".85"/></g>'],
  AVAX:['#E84142','<path fill="#fff" d="M16.1 8.8c.5-.9 1.3-.9 1.8 0l2.1 3.7c.4.8.4 1.8 0 2.6l-3.9 6.8c-.5.8-1.2 1.2-2.1 1.2H9.6c-1 0-1.4-.7-.9-1.5l7.4-12.8zm3.7 9.7c.5-.8 1.3-.8 1.8 0l1.9 3.1c.5.8.1 1.5-.9 1.5h-3.7c-1 0-1.4-.7-.9-1.5l1.8-3.1z"/>'],
  LINK:['#2A5ADA','<path fill="#fff" d="M16 6.8l-7.8 4.5v9.4L16 25.2l7.8-4.5v-9.4L16 6.8zm4.8 12.1L16 21.7l-4.8-2.8v-5.8L16 10.3l4.8 2.8v5.8z"/>'],
  DOGE:['#C2A633','<path fill="#fff" d="M11.6 9.2h4.7c4.3 0 7.1 2.7 7.1 6.8s-2.8 6.8-7.1 6.8h-4.7V9.2zm2.8 2.4v8.8h1.9c2.7 0 4.2-1.7 4.2-4.4s-1.5-4.4-4.2-4.4h-1.9z"/><path fill="#fff" d="M10 15h7.6v2H10z"/>'],
  DOT:['#E6007A','<g fill="#fff"><ellipse cx="16" cy="8.5" rx="3" ry="1.8"/><ellipse cx="16" cy="23.5" rx="3" ry="1.8"/><ellipse cx="9.6" cy="12.2" rx="1.8" ry="3" transform="rotate(-60 9.6 12.2)"/><ellipse cx="22.4" cy="19.8" rx="1.8" ry="3" transform="rotate(-60 22.4 19.8)"/><ellipse cx="9.6" cy="19.8" rx="1.8" ry="3" transform="rotate(60 9.6 19.8)"/><ellipse cx="22.4" cy="12.2" rx="1.8" ry="3" transform="rotate(60 22.4 12.2)"/></g>'],
  LTC:['#345D9D','<path fill="#fff" d="M14.1 9h3.1l-1.6 5.9 2.3-.8-.6 2.1-2.3.8-1 3.4h7.1l-.7 2.6H10.2l1.6-5.5-2.1.7.6-2.1 2.1-.7L14.1 9z"/>'],
  BCH:['#0AC18E','<path fill="#fff" d="M20.3 13.7c-.2-1.8-1.6-2.5-3.4-2.6l-.4-2.5-1.6.3.4 2.4-1.3.2-.4-2.4-1.6.3.4 2.5-3.2.6.3 1.7 1.2-.2c.6-.1.9.2 1 .7l1.2 7.1c0 .3-.1.7-.7.8l-1.2.2.3 1.8 3.2-.6.4 2.5 1.6-.3-.4-2.4 1.3-.2.4 2.4 1.6-.3-.4-2.5c2.7-.6 4.4-1.7 4-4.2-.2-1.7-1.1-2.5-2.6-2.6.9-.7 1.3-1.6 1-2.9zm-1.9 5.5c.3 1.8-2.9 2.2-3.9 2.4l-.6-3.5c1-.2 4.2-.7 4.5 1.1zm-.8-4.9c.3 1.6-2.4 2-3.3 2.1l-.5-3.1c.9-.2 3.5-.6 3.8 1z"/>'],
  UNI:['#FF007A','<path fill="#fff" d="M11.8 9.2h2.6v7.4c0 1.8.8 2.8 2.2 2.8 1.5 0 2.3-1 2.3-2.8V9.2h2.6v7.5c0 3.3-2 5.3-4.9 5.3s-4.8-2-4.8-5.3V9.2z"/><circle cx="21.5" cy="9.5" r="1.4" fill="#fff"/>'],
  AAVE:['#6F58C9','<path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M10.5 22.8L16 9.2l5.5 13.6"/><path fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" d="M12.2 17.5h4.2"/>'],
  SUI:['#4DA2FF','<path fill="#fff" d="M16 7.4c-2.8 3.6-6.2 7.1-6.2 11a6.2 6.2 0 1 0 12.4 0c0-3.9-3.4-7.4-6.2-11zm0 14.9a3.8 3.8 0 0 1-3.8-3.8c0-1.6 1-3.4 2.4-5.2.3 1.7 1.3 2.7 2.7 3.6 1.2.8 2.3 1.7 2.5 3.1a3.8 3.8 0 0 1-3.8 2.3z"/>'],
  NEAR:['#1A1E26','<path fill="#fff" d="M10.8 9.4h2.5l5.4 8.2V9.4h2.5v13.2h-2.5l-5.4-8.2v8.2h-2.5V9.4z"/>'],
  BNB:['#F3BA2F','<path fill="#fff" d="M16 7.4l2.8 2.8-5.6 5.6-2.8-2.8L16 7.4zm0 17.2l-2.8-2.8 5.6-5.6 2.8 2.8-5.6 5.6zM7.4 16l2.8-2.8 2.8 2.8-2.8 2.8L7.4 16zm11.6 0l2.8-2.8 2.8 2.8-2.8 2.8-2.8-2.8zM16 13.5l2.5 2.5-2.5 2.5-2.5-2.5 2.5-2.5z"/>'],
  ATOM:['#2E3148','<circle cx="16" cy="16" r="2.2" fill="#fff"/><ellipse cx="16" cy="16" rx="8.6" ry="3.4" fill="none" stroke="#fff" stroke-width="1.6"/><ellipse cx="16" cy="16" rx="8.6" ry="3.4" transform="rotate(60 16 16)" fill="none" stroke="#fff" stroke-width="1.6"/><ellipse cx="16" cy="16" rx="8.6" ry="3.4" transform="rotate(120 16 16)" fill="none" stroke="#fff" stroke-width="1.6"/>'],
  TON:['#0098EA','<path fill="none" stroke="#fff" stroke-width="2.1" stroke-linejoin="round" d="M16 23.6L9.4 11.4c-.4-.8.1-1.8 1-1.8h11.2c.9 0 1.4 1 1 1.8L16 23.6zM16 9.6v14"/>'],
};
export function cryptoGlyph(symbolOrPair) {
  const sym=String(symbolOrPair||'').trim().toUpperCase().split(/[-/]/)[0];
  const entry=CRYPTO_MARKS[sym];
  if(entry){
    const [bg,shape]=entry;
    return `<svg class="pt-symbol-icon pt-crypto-logo" viewBox="0 0 32 32" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="15.5" fill="${bg}"/>${shape}</svg>`;
  }
  const label=sym.replace(/[^A-Z0-9]/g,'').slice(0,3)||'C';
  return `<svg class="pt-symbol-icon pt-crypto-logo" viewBox="0 0 32 32" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="15.5" fill="#232936"/><text x="16" y="20" text-anchor="middle" fill="#f2f1ed" font-size="11" font-weight="700" font-family="Inter,sans-serif">${label}</text></svg>`;
}
