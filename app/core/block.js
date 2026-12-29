// Ad and tracker domains. Deliberately left out, because blocking them breaks things people need:
// payment and anti-fraud providers, sign-in SDKs (connect.facebook.net, sc-static.net), consent and
// captcha services, and video delivery or player SDKs (imasdk, fwmrm, conviva, mux, demdex).

const DOMAINS = `
doubleclick.net googlesyndication.com googleadservices.com google-analytics.com googletagservices.com
googletagmanager.com adservice.google.com app-measurement.com 2mdn.net invitemedia.com admob.com
amazon-adsystem.com assoc-amazon.com
adnxs.com adnxs-simple.com rubiconproject.com pubmatic.com openx.net openx.com casalemedia.com indexww.com
criteo.com criteo.net taboola.com taboolasyndication.com outbrain.com outbrainimg.com zemanta.com
adsrvr.org adform.net adformdsp.net smartadserver.com sharethrough.com triplelift.com 3lift.com teads.tv
yieldmo.com gumgum.com sovrn.com lijit.com 33across.com contextweb.com pulsepoint.com advertising.com
adtechus.com adtech.de atwola.com ads.yahoo.com analytics.yahoo.com gemini.yahoo.com media.net
spotxchange.com spotx.tv stickyadstv.com tremorhub.com tremorvideo.com yieldlab.net yieldlove.com
improvedigital.com 360yield.com bidswitch.net smaato.net inmobi.com mopub.com applovin.com applvn.com
unityads.unity3d.com vungle.com chartboost.com ironsrc.com supersonicads.com adcolony.com inner-active.mobi
fyber.com tapjoy.com startappservice.com mobfox.com millennialmedia.com nexage.com rhythmone.com
1rx.io unrulymedia.com undertone.com conversantmedia.com dotomi.com emxdgt.com sonobi.com lkqd.net
districtm.io districtm.ca kargo.com nativo.com postrelease.com ntv.io adkernel.com admixer.net adyoulike.com
omnitagjs.com seedtag.com richaudience.com onetag-sys.com aniview.com vidoomy.com themoneytizer.com
ezoic.net ezojs.com mediavine.com adthrive.com cpmstar.com buysellads.com buysellads.net carbonads.com
carbonads.net servedby-buysellads.com adroll.com perfectaudience.com steelhousemedia.com
mathtag.com mediamath.com turn.com rfihub.com rfihub.net rocketfuel.com sitescout.com simpli.fi
dstillery.com media6degrees.com w55c.net choicestream.com adgrx.com gwallet.com acuityplatform.com
eyeota.net crwdcntrl.net lotame.com bluekai.com krxd.net exelator.com exelate.com rlcdn.com
pippio.com agkn.com adsymptotic.com tapad.com crosswise.com drawbridge.com liadm.com liveintent.com
intentiq.com id5-sync.com adentifi.com bttrack.com narrative.io owneriq.net skimresources.com viglink.com
sail-horizon.com semasio.net weborama.com weborama.fr zeotap.com permutive.com permutive.app
audigent.com ad.gt prebid.org adlightning.com confiant-integrations.net
moatads.com moatpixel.com adsafeprotected.com iasds01.com doubleverify.com adlooxtracking.com
serving-sys.com sizmek.com flashtalking.com eyewonder.com pointroll.com innovid.com celtra.com
adition.com adspirit.de adscale.de stroeerdigitalgroup.de ligatus.com plista.com revcontent.com mgid.com
zergnet.com content.ad adblade.com disqusads.com
propellerads.com propeller-tracking.com popads.net popcash.net popunder.net exoclick.com exosrv.com
juicyads.com trafficjunky.net trafficjunky.com trafficfactory.biz adsterra.com adsterratools.com
onclickads.net onclicksuper.com hilltopads.net clickadu.com adcash.com admaven.com ad-maven.com
revenuehits.com clicksor.com infolinks.com intellitxt.com vibrantmedia.com kontera.com chitika.net
bidvertiser.com yllix.com adk2.com ero-advertising.com plugrush.com tsyndicate.com
scorecardresearch.com comscore.com quantserve.com quantcount.com chartbeat.com chartbeat.net parsely.com
imrworldwide.com effectivemeasure.net gemius.pl hit.gemius.pl xiti.com at-internet.com etracker.com
etracker.de ioam.de ivwbox.de webtrekk.net wt-eu02.net mapp.com 2o7.net omtrdc.net adobedtm.com
webtrends.com webtrendslive.com coremetrics.com statcounter.com histats.com clicky.com getclicky.com
sitemeter.com woopra.com gosquared.com kissmetrics.com kissmetrics.io mixpanel.com mxpnl.com
amplitude.com heapanalytics.com segment.io cdn.segment.com rudderlabs.com mparticle.com tealiumiq.com
tiqcdn.com ensighten.com snowplowanalytics.com matomo.cloud piwik.pro plausible.io usefathom.com
hotjar.com hotjar.io fullstory.com mouseflow.com crazyegg.com clarity.ms luckyorange.com
luckyorange.net inspectlet.com smartlook.com sessioncam.com decibelinsight.net quantummetric.com
contentsquare.net clicktale.net logrocket.com logrocket.io lr-ingest.io userreport.com
optimizely.com visualwebsiteoptimizer.com vwo.com abtasty.com omnisnippet1.com kameleoon.eu kameleoon.com
nr-data.net js-agent.newrelic.com cloudflareinsights.com speedcurve.com pingdom.net
ads-twitter.com analytics.twitter.com ads-api.twitter.com px.ads.linkedin.com ads.linkedin.com
snap.licdn.com analytics.tiktok.com business-api.tiktok.com tr.snapchat.com ct.pinterest.com
events.redditmedia.com alb.reddit.com pixel-config.reddit.com bat.bing.com mc.yandex.ru an.yandex.ru
yandexadexchange.net adfox.ru top-fwz1.mail.ru ads.vk.com an.facebook.com
appsflyer.com adjust.com kochava.com singular.net flurry.com branch-metrics.com tenjin.io
braze-analytics.com onesignal.com pushwoosh.com pushengage.com pushcrew.com izooto.com webpushr.com
marketo.net mktoresp.com pi.pardot.com eloqua.com en25.com hs-analytics.net hsadspixel.net hs-banner.com
klaviyo.com exacttarget.com emarsys.net sailthru.com bounceexchange.com bouncex.net
cxense.com cxpublic.com tynt.com addthis.com addthisedge.com sharethis.com shareaholic.com
demandbase.com company-target.com bizible.com 6sc.co 6sense.com leadfeeder.com lfeeder.com clearbit.com
albacross.com leadforensics.com
impactradius-event.com pjtra.com pjatr.com anrdoezrs.net dpbolvw.net tkqlhce.com jdoqocy.com
kqzyfj.com awin1.com dwin1.com shareasale.com linksynergy.com partnerize.com prf.hn tradedoubler.com
zanox.com webgains.com clickbank.net avantlink.com
coinhive.com coin-hive.com crypto-loot.com cryptoloot.pro coinimp.com jsecoin.com webminepool.com minero.cc
`;

export const BLOCK_RULES = Object.freeze(
  [...new Set(DOMAINS.split(/\s+/).filter(Boolean))].map((domain) => Object.freeze({ domain })),
);

const blocked = new Set(BLOCK_RULES.map((r) => r.domain));

// Endings under which unrelated owners register names, so "a.co.uk" and "b.co.uk" are different sites.
const SHARED_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.za', 'com.br', 'com.ar',
  'com.mx', 'com.co', 'co.in', 'co.jp', 'ne.jp', 'or.jp', 'co.kr', 'com.cn', 'com.hk', 'com.tw', 'com.sg', 'com.my',
  'com.tr', 'com.ua', 'com.pl', 'co.il', 'co.id', 'co.th', 'github.io', 'gitlab.io', 'netlify.app', 'vercel.app',
  'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'herokuapp.com', 'appspot.com', 'blogspot.com',
  'cloudfront.net', 'azurewebsites.net', 's3.amazonaws.com',
]);

function siteOf(host) {
  if (host.startsWith('[') || /^[\d.]+$/.test(host)) return host;
  const labels = host.split('.');
  const take = SHARED_SUFFIXES.has(labels.slice(-2).join('.')) ? 3 : 2;
  return labels.slice(-take).join('.');
}

function hostOf(url) {
  try {
    const u = new URL(url);
    return /^(https?|wss?):$/.test(u.protocol) ? u.hostname.replace(/\.$/, '') : '';
  } catch {
    return '';
  }
}

/** True for a third-party request to a listed domain. Whether blocking is on is the caller's choice. */
export function isBlocked(requestUrl, pageUrl) {
  const request = hostOf(requestUrl);
  const page = hostOf(pageUrl);
  if (!request || !page || siteOf(request) === siteOf(page)) return false;
  for (let name = request; name.includes('.'); name = name.slice(name.indexOf('.') + 1)) {
    if (blocked.has(name)) return true;
  }
  return false;
}
