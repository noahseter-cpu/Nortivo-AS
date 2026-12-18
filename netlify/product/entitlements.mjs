import { fail } from '../terminal/security.mjs';
import { isOwnerAccount } from './owner.mjs';
export const FEATURES=Object.freeze({portfolio:['portfolio.write','market.read','news.read','calendar.read','ai.basic'],pro:['portfolio.write','market.read','news.read','calendar.read','ai.basic','ai.advanced','strategy.write','backtest.run','scan.run','broker.connect','order.submit','automation.run']});
// The latest paid invoice may start after the current period. Resolve the
// active purchase on every read, including when no webhook arrives at rollover.
// Leave provider contract fields (currentPeriodStart/End, nextCharge) intact.
export function billingAt(billing,now=Date.now()) {
 const {priorPaidPeriods=[],...latest}=billing??{};
 if((latest.paidFrom??latest.currentPeriodStart??0)<=now)return latest;
 const current=priorPaidPeriods.find(period=>period.paidFrom<=now&&now<period.paidUntil);
 return current?{...latest,...current}:{...latest,tier:null};
}

export function deriveEntitlements(account={},now=Date.now()) {
 const billing=billingAt(account.billing,now),paidUntil=Number(billing.paidUntil)||0,owner=isOwnerAccount(account);
 const paidFrom=Number(billing.paidFrom??billing.currentPeriodStart??0);
 const tier=owner?'pro':!account.disabled&&account.emailVerified===true&&paidUntil>now&&paidFrom<=now&&['portfolio','pro'].includes(billing.tier)?billing.tier:'none';
 return {tier,features:[...(FEATURES[tier]||[])].filter(f=>!account.deletionRequest||!['broker.connect','order.submit','automation.run','strategy.write'].includes(f)),paidUntil:owner?null:paidUntil||null,reason:owner?'owner':account.disabled?'account_disabled':account.emailVerified!==true?'email_verification_required':tier==='none'?'subscription_required':'paid',...(owner?{billingExempt:true,unlimited:true}:{})};
}
export function requireEntitlement(account,feature,now=Date.now()) {const e=deriveEntitlements(account,now);if(!e.features.includes(feature))fail(!account?.emailVerified?'EMAIL_VERIFICATION_REQUIRED':'UPGRADE_REQUIRED',!account?.emailVerified?'Verify your email before using paid features.':'This feature requires an active subscription that includes it.',403);return e;}
