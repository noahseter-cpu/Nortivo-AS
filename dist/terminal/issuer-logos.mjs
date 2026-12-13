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
wtfc wts wtw www wynn xhr xncr xpel zbra zws`.split(/\s+/));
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
  BABA:'9988-hk', TM:'7203-t', SONY:'6758-t', HSBC:'hsba-l', NVO:'novo-b-co',
  SAP:'sap-de', AZN:'azn-l', RACE:'race-mi', TTE:'tte-pa', TCEHY:'0700-hk',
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
