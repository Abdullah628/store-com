import type { PolicyPage } from './types';

/**
 * Fallback copy for the standard policy slugs. Used when the merchant
 * hasn't authored their own policy in the portal yet — the storefront
 * still renders a sensible page so footer links never 404.
 *
 * Each entry maps a slug → a PolicyPage shape. The body is plain
 * HTML using <h2> headings; the storefront's policy page styles each
 * <h2> + the prose underneath as a soft grey rounded section card,
 * matching the Figma.
 *
 * Merchant overrides always win — see app/policies/[slug]/page.tsx.
 */
export const POLICY_DEFAULTS: Record<string, PolicyPage> = {
  'refund-return': {
    id: 'default-refund-return',
    slug: 'refund-return',
    title: 'Refund & Return Policy',
    intro:
      'We Thank You for Choosing BrainyBoxBD.\nIf you are not completely satisfied with your purchase and delivery, we are here to help.',
    body: `
<h2>Return Policy:</h2>
<p>To be eligible for a return, you must prove that a wrong, damaged item, or a defective item different from what you originally ordered was delivered to you.</p>
<p>Your item must be in the same condition that you received it - unused, in its original state. Your item must be in the original product packaging that was provided to you, including any boxes, seals, or tags. You must request a return by calling our helpline or by submitting a request through the designated "Request Complain" or "Return Request" button/section from the Website or App.</p>
<p>To complain about an item/delivery issue (wrong item, damages, defective), the customer needs to show proof (e.g. clear photos or video) that BrainyBoxBD provided the wrong, damaged, or defective item as a matter of audit purposes.</p>
<p>As per regular e-commerce practice, Customers are strongly encouraged to check the delivery package and its contents carefully, ideally in front of our delivery personnel (for inside Dhaka deliveries) or immediately upon receiving it from the courier (for National deliveries). This allows customers to instantly inform us in the moment if there are any visible issues.</p>
<p>After delivery, if any customer wants to complain about any item's authenticity, damage, item short, or wrong item dispatched, BrainyBoxBD reserves the right to assess the validity of such a complaint, especially if the package was not checked upon delivery. Complaints made significantly after the time of delivery may be difficult to verify.</p>
<p>In case the customer needed to receive his/her delivery through another receiver, then that receiver is responsible for checking the items on behalf of the customer. BrainyBoxBD may not accept complaints later if the items were not checked by the receiver upon delivery.</p>
<p>As a formal process, we also request all customers to check the items against the invoice we are providing while delivery. If any issues are noted, these should be communicated immediately within the complaint timeframe specified below.</p>
<p>If the customer has proof of evidence (e.g. unboxing video showing the issue, clear photos of damage before use), then within 5 hours of receiving the item, the customer could request a return if there has been found any wrong item, wrong quantity, Damaged item, or a product believed to be defective upon initial inspection. Then our team will take the initiatives to process those items for return immediately within the next 24 hr.</p>
<p>If the item needs to be returned due to the mismanagement of the BrainyBoxBD team (e.g. wrong item dispatched, wrong quantity, damaged item, clearly defective item), then the customer doesn't need to pay any amount for the return delivery, and no delivery cost will be charged for replacing the item. As an added advantage, with that return/replacement delivery, customers can place any new order without delivery charges for that instance.</p>
<p>If the item needs to be returned due to the customer's end issues (e.g., misplaced order, wants to return an extra item, changed mind, item not suitable after ordering correctly), then the customer must pay the delivery cost for returning those items. BrainyBoxBD will process a refund after deducting 15% from the invoice price for the returned items to cover processing and restocking costs.</p>
<p>After receiving the returned product at our office, the BrainyBoxBD team will check and audit the item to verify if it was our product, confirm the reason for return, and check if the item is in a physically good, unused condition, suitable for reselling.</p>
<p>If any issues are found during the audit (e.g., the product is used, damaged by the customer, not the item sent by us, or otherwise not eligible for return as per this policy), then NO RETURN AMOUNT or REFUND will be provided.</p>
<p>The amount for eligible returned products (after any applicable deductions) will primarily be added to the customer's BrainyBoxBD Wallet/Rewards Point balance so that she/he could re-purchase any item from BrainyBoxBD again.</p>
<p>No return will be provided as Cash. Refunds or wallet credits will be processed via an official digital channel to make the transaction formal and legal.</p>

<h2>Which Products are not eligible for Returns?</h2>
<ul>
<li>If the item has been opened, partially used, or disfigured by the customer after delivery. The user is strongly advised to check the package carefully at the time of acceptance of products by the user from the user's delivery rider or courier.</li>
<li>If the product has been tampered with by the customer after delivery.</li>
<li>If the product packaging and packaging box or packaging seal has been tampered with or broken by the customer after delivery. The user is strongly advised to check the package carefully at the time of acceptance of products by the user from the user's delivery rider/courier and it is emphasized that the user should not accept the order if the package appears to have been tampered with externally upon delivery acceptance.</li>
<li>If it is mentioned on the product detail page that the product is non-returnable.</li>
<li>Items that have been assembled or installed.</li>
<li>Products damaged due to misuse, improper handling, or accidents after delivery.</li>
<li>Products without original packing, unless the packing was missing or damaged upon delivery and reported immediately.</li>
<li>Items where the serial number / UPC number/ barcode (if originally present) is missing or tampered with.</li>
<li>Any damage/defect which is not an inherent manufacturing defect or was not present at the time of delivery.</li>
</ul>

<h2>Exchange Process:</h2>
<p>Customers can request an exchange for an eligible return (e.g., wrong size/color sent if applicable, or replacement for a defective item). The customer will place an exchange request with the below information:</p>
<ul>
<li>Return item name and quantity.</li>
<li>Required item name and quantity (for exchange).</li>
<li>Original purchasing invoice.</li>
<li>Proof of the reason for exchange (e.g., photos of the wrong item, video of defect).</li>
</ul>
<p>The customer service agent will process the request. Once it gets approved, the team will arrange for the return pick-up (if applicable) and the dispatch of the exchange item. The customer will be updated throughout the process.</p>

<h2>Refund Policy:</h2>
<p>Refund requests will be processed under the mentioned situations.</p>
<ul>
<li>Sometimes customers misplace orders & complete the payment, and the order cannot be fulfilled.</li>
<li>Sometimes the company can't provide the desired item(s) due to stock issues or other reasons.</li>
<li>For courier delivery where a minimum order value or advance payment was required, if the item can't be arranged or delivered.</li>
<li>For eligible returned items as per the Return Policy (after deduction if applicable).</li>
</ul>
<p>Any Refund will be executed &amp; completed within 1 to 7 working days after the refund is approved and processed. Note that timeline may vary depending on the original payment method and the processing times of banks or payment gateways.</p>
<p>For some technical difficulties, if any extra time will be required to complete the refund, we will inform the customer and will share updates. For such a context, the customer should be supportive of the process to complete the refund.</p>
<p>Refund should preferably be processed to the same channel from where the customer paid earlier.</p>
<p>For instant refunds for canceled orders or returns leading to a wallet credit, customers may get an auto refund into his/her BrainyBoxBD Wallet/Rewards balance to make another order with the same amount.</p>
<p>For the BrainyBoxBD Wallet/Reward refund will be like the instant like other e-commerce company practices. By using the BrainyBoxBD Wallet/Reward customers can order any item from BrainyBoxBD again. BrainyBoxBD Wallet/Reward may have terms regarding minimum limits or expiry based on business requirements, subject to change with notice.</p>
<p>If any transaction has been found with huge Transaction fees (more than BDT1-50) and the customer didn't consult with the BrainyBoxBD team before placing the order, then the company may deduct the Transaction fees from his refund amount while the refund has been initiated.</p>
<p>The customer must have to provide the invoice/order number. Customers must have purchased the product from brainyboxbd.com.</p>

<h2>Supply Policy:</h2>
<p>BrainyBoxBD itself does not produce or manufacture any product. Therefore, the company sources products from various suppliers and attempts to control the quality upon receiving stock, but does not give quality assurance for every individual toy. We believe the original manufacturer/vendor/supplier is responsible for the inherent quality of every product.</p>
<p>If any user finds any product quality, functionality, or Packaging issues at the time of receiving the order delivery, and can provide immediate proof (e.g., video unboxing showing the issue), BrainyBoxBD will take liability and will accept the return of that product as per the Return Policy. If the user faces any issue with the product quality or functionality after 12 hours of the provided delivery, we will consider it as a potential lacking of quality assurance from the manufacturers or suppliers, or an issue that occurred after delivery, making a return request subject to further verification and potentially not eligible if misuse or post-delivery damage is suspected.</p>
<p>All products and package contents displayed on the website are subject to change and are availability from our suppliers. Actual toys within a package might vary slightly from images or descriptions based on stock availability, though we aim to provide comparable value and sensory experience.</p>

<h2>Delivery:</h2>
<p>Delivery costs are non-refundable if the return is due to a customer's error (e.g., changed mind, misplaced order). If you return an item due to customer error and receive a refund (less the 15% deduction), the original delivery cost is forfeited.</p>
<p>If the return is due to a BrainyBoxBD error (wrong/damaged/defective item), BrainyBoxBD will cover the return delivery cost and the cost of shipping a replacement (if applicable).</p>

<h2>Contact Us:</h2>
<p>If you have any questions on how to return your product to us, please contact us via our helpline or email support@brainyboxbd.com.</p>
    `,
    publishedAt: null,
    updatedAt: null,
    seo: {
      title: 'Refund & Return Policy',
      description:
        'Our refund and return policy explains how to request a refund, return an item, or exchange a product on brainyboxbd.com.',
      keywords: 'refund policy, return policy, exchange',
    },
  },

  'terms-conditions': {
    id: 'default-terms',
    slug: 'terms-conditions',
    title: 'Terms & Conditions',
    intro: '',
    body: '<p>The merchant has not published their Terms &amp; Conditions yet. Please check back soon.</p>',
    publishedAt: null,
    updatedAt: null,
    seo: { title: '', description: '', keywords: '' },
  },

  privacy: {
    id: 'default-privacy',
    slug: 'privacy',
    title: 'Privacy Policy',
    intro: '',
    body: '<p>The merchant has not published their Privacy Policy yet. Please check back soon.</p>',
    publishedAt: null,
    updatedAt: null,
    seo: { title: '', description: '', keywords: '' },
  },

  disclaimer: {
    id: 'default-disclaimer',
    slug: 'disclaimer',
    title: 'Disclaimer',
    intro: '',
    body: `
<h2>LEGAL DISCLAIMER CONDITIONS FOR ACCESS AND USE:</h2>
<p>Welcome to the brainyboxbd.com website. All of the information provided in and through the Website located at www.brainyboxbd.com is intended solely for general information regarding our products, sensory play concepts, and services. This information should NOT be relied upon for specific developmental diagnosis, therapeutic treatment, or individual care plans for your child.</p>
<p>This website is not a substitute for professional developmental, medical, or therapeutic advice. The information provided is only for general product and sensory play informational purposes.</p>
<p>The information contained on this Website is not a substitute for professional advice or treatment from qualified professionals such as pediatricians, developmental therapists, occupational therapists, or other healthcare providers. The author of www.brainyboxbd.com strongly encourages clients, parents, guardians, and their families to consult with qualified professionals for treatment, assessment, and related advice on individual needs and circumstances.</p>
<p>It is strongly encouraged that clients, parents, and guardians consult with qualified medical or developmental professionals for advice on individual cases, especially if a child has any existing health conditions, developmental considerations, special needs, or allergies, before using specific toys or engaging in certain play activities discussed on this website. Decisions relating to a child's development, health, and therapeutic interventions should be made only after discussing the risks and benefits with relevant healthcare or developmental providers, taking into account your child's personal history, current situation, and future needs. If your child has a medical condition, allergies, or is undergoing any therapy, consult that physician or therapist before using products or services discussed on this website and before making any changes to their routine based on information found here.</p>
<p>User Supervision and Safety: You are responsible for supervising your child's use of any products purchased from BrainyBoxBD. Ensure toys are used safely and are age-appropriate for your child. Always inspect toys for damage before giving them to a child.</p>
<p>By using this Website, you represent that you are at least 18 years old or are accessing and using the Website under the supervision of a parent or legal guardian who agrees to be bound by these Terms.</p>
<p>The authors and BrainyBoxBD cannot guarantee that the information or products on this Website are safe and proper for every child or every reader, as individual needs and circumstances vary greatly. For this reason, this Website and its content are offered without warranties or guarantees of any kind, express or implied, and the authors and BrainyBoxBD disclaim any liability, loss, or damage caused by the contents or the use of products, either directly or consequentially.</p>
<p>Products, services, and methods discussed or sold on this Website are not intended to diagnose, treat, cure, or prevent any disease, developmental delay, or medical condition.</p>

<h2>Disclaimer of Liability:</h2>
<p>Neither BrainyBoxBD nor its contributors shall be held liable for any improper or incorrect use of the information described and/or contained herein or any improper or unsafe use of products purchased through this Website, and assumes no responsibility for anyone's use of the information or products.</p>
<p>In no event shall BrainyBoxBD website or its contributors be liable for any direct, indirect, incidental, special, exemplary, or consequential damages (including, but not limited to, procurement of substitute goods or services, loss of use, data, or profits, or business interruption) however caused and on any theory of liability, whether in contract, strict liability, tort (including negligence or otherwise), or any other theory arising in any way out of the access to or use of this Website or products purchased from it, even if advised of the possibility of such damage.</p>
<p>This disclaimer of liability applies to any damages or injury, whether based on alleged breach of contract, tortious behavior, negligence, or any other cause of action, including but not limited to damages or injuries caused by any failure of performance, error, omission, interruption, deletion, defect, delay in operation or transmission, computer virus, communication line failure, and/or theft, destruction, or unauthorized access to, alteration of, or use of any record, or injuries or damages arising from the use, misuse, or supervision (or lack thereof) of products purchased from BrainyBoxBD.</p>

<h2>Indemnification:</h2>
<p>User agrees to defend, indemnify, and hold harmless, BrainyBoxBD website, its contributors, any entity jointly created by them, their respective affiliates, and their respective directors, officers, employees, and agents from and against all claims and expenses, including attorneys' fees, arising out of the use of the on-line service by user or user's account, or from the use or misuse of products purchased by the user from BrainyBoxBD.</p>

<h2>Disclaimer of Warranties/Accuracy and Use of Data/Computer Viruses:</h2>
<p>Although the data and information found using BrainyBoxBD website has been produced and processed from sources believed to be reliable, no warranty expressed or implied is made regarding the accuracy, adequacy, completeness, legality, reliability, or usefulness of any information.</p>
<p>This disclaimer applies to both isolated and aggregate uses of the information. BrainyBoxBD provides this information on an "AS IS" basis. All warranties of any kind express or implied, including but not limited to the IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, freedom from contamination by computer viruses, and non-infringement of proprietary rights ARE DISCLAIMED.</p>
<p>Changes may be periodically added to the information herein; these changes may or may not be incorporated in any new version of the publication. If the user has obtained information from BrainyBoxBD from a source other than BrainyBoxBD.com, the user must be aware that electronic data can be altered subsequent to original distribution. Data can also quickly become out-of-date.</p>
<p>It is recommended that the user pay careful attention to the contents of any information obtained and consider contacting a qualified professional with any questions regarding appropriate use or applicability to their specific situation.</p>

<h2>Disclaimer of Endorsement:</h2>
<p>BrainyBoxBD is a distributor of content sometimes supplied by third parties and users (such as product reviews). Any opinions, advice, statements, services, offers, or other information or content expressed or made available by third parties, including information providers, users, or others, are those of the respective author(s) or distributor(s) and do not necessarily state or reflect those of BrainyBoxBD.</p>
<p>Reference herein to any specific commercial products (other than those sold by BrainyBoxBD), process, or service by trade name, trademark, manufacturer, or otherwise, does not constitute or imply its endorsement, recommendation, or favoring by BrainyBoxBD, and such reference shall not be used for advertising or product endorsement purposes without explicit permission.</p>

<h2>Disclaimer for Hypertext Links:</h2>
<p>Neither BrainyBoxBD nor its contributors is responsible for the contents of any off-site pages that reference, or that are referenced by BrainyBoxBD. The user specifically acknowledges that neither BrainyBoxBD nor its contributors is liable for any defamatory, offensive, misleading, or illegal conduct of other users, links to third parties, and that the risk of injury from the foregoing rests entirely with the user.</p>
<p>Links from BrainyBoxBD on the World Wide Web to other sites, or from other sites to BrainyBoxBD, do not constitute an endorsement by BrainyBoxBD. These links are for convenience only. It is the responsibility of the user to evaluate the content and usefulness of information obtained from other sites.</p>

<h2>Disclaimer of Duty to Continue Provision of the Data:</h2>
<p>Due to the dynamic nature of the Internet, resources that are free and publicly available one day may require a fee or restricted access the next, and the location of items may change as menus, home pages, and files are reorganized.</p>
<p>User expressly agrees that use of BrainyBoxBD is at the user's sole risk. Neither BrainyBoxBD, any entity jointly created by them, any of their affiliates, or any of their respective directors, officers, employees, agents, third-party content providers, or licensors warrants that the service will be uninterrupted or error-free.</p>

<h2>Choice of Law:</h2>
<p>Construction of the disclaimers above and resolution of disputes thereof are governed by the laws of Bangladesh.</p>

<h2>ADDITIONAL LEGAL INFORMATION AND TERMS OF USE</h2>

<h2>Scope of use:</h2>
<p>BrainyBoxBD invites you to view, use, and download a single copy of this Website for your personal information, non-commercial use provided that you keep intact all copyright, trademark, and other proprietary rights notices.</p>

<h2>No Warranties:</h2>
<p>All content on this Website is provided to you on an "as is," "as available" basis without warranty of any kind, either express or implied, including but not limited to the implied warranties of merchantability, fitness for a particular purpose, and non-infringement. BrainyBoxBD makes no warranty as to the accuracy, completeness, currency, or reliability of any content available through this web site. BrainyBoxBD makes no representations or warranties that use of this Website will be uninterrupted or error-free. You are responsible for taking all precautions necessary to ensure that any content you may obtain from this Website is free of viruses.</p>

<h2>Limitation of Liability:</h2>
<p>BrainyBoxBD specifically disclaims any and all liability, whether based in contract, strict liability, or otherwise, for any direct, indirect, incidental, consequential, or special damages arising out of or in any way connected with access to or use of this Website or products purchased from this Website even if BrainyBoxBD has been advised of the possibility of such damages, including but not limited to reliance by any party on any content obtained through use of this Website, or injuries or damages arising from the use, misuse, or supervision (or lack thereof) of products purchased from BrainyBoxBD, or that arises in connection with mistakes or omissions in, or delays in transmission of, information to or from the user, interruptions in telecommunications connections to the Website or viruses, whether caused in whole or in part by negligence, acts of god, telecommunications failures, theft or destruction of, or unauthorized access to the Website or related information.</p>

<h2>Email:</h2>
<p>You understand that the Internet is public and that e-mail communications between you and BrainyBoxBD via this Website are subject to the risk of being viewed by other parties. Accordingly, you agree not to transmit highly sensitive confidential or proprietary information relating to you or your business or your child's specific medical or developmental conditions to BrainyBoxBD via unencrypted email.</p>

<h2>Copyright:</h2>
<p>BrainyBoxBD website and its logo are copyright protected. You may not modify, perform, display, reproduce, or distribute (a) content on this Website (other than as set forth herein), (b) the design or layout of the Website or individual sections of the design or layout of the Website, or (c) BrainyBoxBD logos without BrainyBoxBD's written permission.</p>

<h2>Modifications:</h2>
<p>BrainyBoxBD reserves the right to modify this Website and the rules and regulations governing its use at any time. Modifications will be posted on the Website, and users are deemed to be apprised of and bound by any changes to the Website. Your continued use of this Website following the posting of changes to these Terms of Use constitutes your acceptance of those changes. BrainyBoxBD may make changes in the products and/or services described in this Website at any time.</p>

<h2>Violation of Rules and Regulations:</h2>
<p>BrainyBoxBD reserves the right to seek all remedies available at law and in equity for violations of the rules and regulations set forth in this Website, including the right to block access from a particular Internet address to the Website.</p>

<h2>Third-party References:</h2>
<p>Any description or reference to non-BrainyBoxBD entities or their respective products or services in this Website is for informational purposes only and does not constitute an endorsement or a recommendation of such products or services by BrainyBoxBD. Any opinions, advice, statements, services, offers, or other information or content expressed or made available by third parties, including information providers, users, or others, are those of the respective author(s) or distributor(s) and do not necessarily state or reflect those of BrainyBoxBD.</p>

<h2>Linked Internet Sites:</h2>
<p>There may be links in this Website which will let you leave the web site. The linked sites are not under the control of BrainyBoxBD, and the content available on the Internet sites linked to this Website does not necessarily reflect the opinion of BrainyBoxBD.</p>
<p>BrainyBoxBD is providing these links to other Internet sites as a convenience to you, and access to any other Internet sites linked to this Website is at your own risk. BrainyBoxBD assumes no responsibility for, or any obligation to monitor, the content of such linked Internet sites. The inclusion of any link does not imply a recommendation or endorsement by BrainyBoxBD of the linked site.</p>

<h2>Governing Law, Forum Selection, and General Provisions:</h2>
<p>This website was created and operated by BrainyBoxBD from its place of business in Dhaka, Bangladesh. BrainyBoxBD makes no representation that the information in the Publication is appropriate or available for use in other locations. Access to this Website from territories where the contents of this Website may be illegal is prohibited. Those who choose to access this Website from other locations do so on their own initiative and are responsible for compliance with applicable local laws. This Agreement shall be governed by and interpreted in accordance with the laws of Bangladesh.</p>

<h2>Severability:</h2>
<p>If a section of this disclaimer is determined by any court or other competent authority to be unlawful and/or unenforceable, the other sections of this disclaimer shall continue in effect.</p>
    `,
    publishedAt: null,
    updatedAt: null,
    seo: {
      title: 'Disclaimer',
      description:
        'Legal disclaimer, terms of use, limitation of liability, and governing law for brainyboxbd.com.',
      keywords: 'disclaimer, terms of use, limitation of liability',
    },
  },

  benefits: {
    id: 'default-benefits',
    slug: 'benefits',
    title: 'Benefits',
    intro: '',
    body: '<p>The merchant has not published a Benefits page yet. Please check back soon.</p>',
    publishedAt: null,
    updatedAt: null,
    seo: { title: '', description: '', keywords: '' },
  },
};

export function getPolicyDefault(slug: string): PolicyPage | null {
  return POLICY_DEFAULTS[slug] || null;
}
