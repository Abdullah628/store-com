// Fixed-page schema registry.
//
// One entry per known storefront page. Defines:
//   · the page's display title in the portal grid
//   · the canonical route path on the storefront
//   · the category (drives the icon / grouping)
//   · the ordered list of sections, each with named fields and
//     their default values
//
// The portal reads this list to render the editor; the storefront
// reads it to know what the fallback content is when a merchant
// hasn't customised a section yet.
//
// Field types:
//   · text       — single-line string
//   · textarea   — multi-line string
//   · richtext   — TipTap HTML
//   · image      — image URL (will be a media picker in the portal)
//   · url        — link href
//   · select     — dropdown with `options: [{label, value}]`
//   · color      — hex color string
//   · repeater   — ordered list of sub-objects, defined by `item`
//
// Adding a new field to an existing page is safe: products in the
// DB just won't have it set yet, and the merge layer falls back to
// the default. Renaming an existing field IS a breaking change —
// either keep both for a migration window or write a backfill.

export const PAGE_SCHEMAS = [
  {
    slug: 'home',
    title: 'Home',
    routePath: '/',
    category: 'home',
    description: 'The main landing page visitors see first.',
    sections: [
      {
        id: 'hero',
        title: 'Hero',
        fields: [
          {
            key: 'eyebrow',
            label: 'Badge tag (over the photo)',
            type: 'text',
            default: '100% natural wooden toys',
            help: 'Small floating tag on top of the hero photo. Leave empty to hide it.',
          },
          {
            key: 'title',
            label: 'Main heading',
            type: 'text',
            default: 'Wooden educational toys made in Bangladesh',
          },
          {
            key: 'subtitle',
            label: 'Subheading (optional 2nd line)',
            type: 'text',
            default: '',
          },
          {
            key: 'body',
            label: 'Body copy',
            type: 'textarea',
            default:
              'For children 0-5 years old · Chemical-free and environmentally friendly',
          },
          {
            key: 'ctaLabel',
            label: 'Button label',
            type: 'text',
            default: 'Choose age',
          },
          {
            key: 'ctaHref',
            label: 'Button link',
            type: 'url',
            default: '#shop-by-age',
          },
          {
            key: 'ctaLabel2',
            label: 'Second button label (desktop only)',
            type: 'text',
            default: 'Explore our packages',
            help: 'Shown alongside the first button on wider screens. Leave empty to hide it.',
          },
          {
            key: 'ctaHref2',
            label: 'Second button link',
            type: 'url',
            default: '#stage-packages',
          },
          {
            key: 'trustBadge1',
            label: 'Trust badge 1',
            type: 'text',
            default: 'In Dhaka in 24 hours',
          },
          {
            key: 'trustBadge2',
            label: 'Trust badge 2',
            type: 'text',
            default: 'Cash on Delivery',
          },
          {
            key: 'imageUrl',
            label: 'Hero image (slide 1)',
            type: 'image',
            default: '',
            help: 'Recommended size: 1600×900. On phones it is cropped to a tall card — add a mobile image below to control that.',
          },
          {
            key: 'mobileImageUrl',
            label: 'Slide 1 — mobile image (optional)',
            type: 'image',
            default: '',
            // Editor shows slide 1's desktop image here until a separate
            // mobile one is added — that's also what phones get.
            fallbackFrom: 'imageUrl',
            help: 'Phones show the desktop image above until you add one here. For best results use a portrait photo (about 1080×1500) with the people/toys in the top half — the text sits over the bottom half.',
          },
          {
            key: 'images',
            label: 'Additional slides',
            type: 'repeater',
            default: [],
            help: 'Add more photos to turn the hero into a slider — they auto-advance behind the same headline and buttons above. Leave empty to keep a single static photo.',
            item: {
              fields: [
                { key: 'image', label: 'Desktop image', type: 'image' },
                {
                  key: 'mobileImage',
                  label: 'Mobile image (optional)',
                  type: 'image',
                  default: '',
                  fallbackFrom: 'image',
                  help: 'Phones show the desktop image until you add one here. A portrait photo (about 1080×1500) fills a phone screen best.',
                },
              ],
            },
          },
        ],
      },
      {
        id: 'shopByAge',
        title: 'Shop by age band',
        fields: [
          {
            key: 'title',
            label: 'Section title',
            type: 'text',
            default: 'How old is your sweetheart?',
          },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default: 'Choose the right toys according to age',
          },
          {
            key: 'note',
            label: 'Small note (below subtitle)',
            type: 'text',
            default: '',
            help: 'An optional smaller line under the subtitle. Leave empty to hide it.',
          },
          {
            key: 'bands',
            label: 'Age circles',
            type: 'repeater',
            default: [],
            help: 'Each round circle opens the shop filtered to its age — worked out from the label (e.g. "0-12 months", "2 year old+"), or from the age categories you pick. A year category also brings its month ranges. Leave the image empty for a coloured circle.',
            item: {
              fields: [
                { key: 'label', label: 'Label', type: 'text' },
                {
                  key: 'categories',
                  label: 'Age categories (optional — overrides the automatic filter)',
                  type: 'categories',
                  emptyText: 'Automatic — the shop is filtered by the age in the label. Pick categories to choose them yourself.',
                },
                {
                  key: 'count',
                  label: 'Item count badge',
                  type: 'text',
                  help: 'Leave empty to show how many toys the circle opens. Type a number to override it, or 0 to hide the badge.',
                },
                { key: 'href', label: 'Custom link (optional — opens this page instead of the shop; old ?age= links are ignored)', type: 'url' },
                { key: 'image', label: 'Circle image', type: 'image' },
                { key: 'color', label: 'Circle background colour', type: 'color' },
              ],
            },
          },
        ],
      },
      {
        id: 'mostPopular',
        title: 'Most Popular Toys',
        fields: [
          {
            key: 'title',
            label: 'Section title',
            type: 'text',
            default: 'The Most Popular Toys',
          },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default: 'Most sold in the last 30 days',
          },
          {
            key: 'source',
            label: 'Which products to feature',
            type: 'select',
            default: 'best-selling',
            options: [
              { label: 'Best selling (this month)', value: 'best-selling' },
              { label: 'Most stock', value: 'most-stock' },
              { label: 'Top rated', value: 'top-rated' },
              { label: 'Newest', value: 'newest' },
              { label: 'Hand-picked (choose below)', value: 'hand-picked' },
            ],
          },
          {
            key: 'limit',
            label: 'How many products',
            type: 'text',
            default: '4',
            help: 'Shown in an auto-scrolling row. 8–12 gives the row variety; with fewer, the same products repeat.',
          },
          {
            key: 'productIds',
            label: 'Hand-picked products',
            type: 'products',
            default: [],
            help: 'Only used when source is "Hand-picked". Drag to reorder.',
          },
          {
            key: 'hideOutOfStock',
            label: 'Hide out-of-stock products',
            type: 'select',
            default: 'yes',
            options: [
              { label: 'Yes — hide sold out', value: 'yes' },
              { label: 'No — show sold out too', value: 'no' },
            ],
          },
          { key: 'ctaLabel', label: 'Button label', type: 'text', default: 'View all toys' },
          { key: 'ctaHref', label: 'Button link', type: 'url', default: '/shop?sort=best-selling' },
        ],
      },
      {
        id: 'whyChoose',
        title: 'Why Choose Us (3 pillars)',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Why Choose BrainyBox?' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default: 'Toys that grow with your child, delivered to your door.',
          },
          {
            key: 'pillars',
            label: 'Pillars',
            type: 'repeater',
            default: [],
            help: 'Each pillar: a small icon circle, a title, and a short line.',
            item: {
              fields: [
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Description', type: 'text' },
                { key: 'image', label: 'Circle image', type: 'image' },
                { key: 'badgeColor', label: 'Circle background tint', type: 'color' },
              ],
            },
          },
          { key: 'ctaLabel', label: 'Button label', type: 'text', default: 'Learn More About Us' },
          { key: 'ctaHref', label: 'Button link', type: 'url', default: '/about' },
        ],
      },
      {
        id: 'stagePackages',
        title: 'Stage packages (filter tabs)',
        fields: [
          {
            key: 'title',
            label: 'Section title',
            type: 'text',
            default: 'Thoughtfully Designed Toy Packages for Every Stage',
          },
          {
            key: 'filters',
            label: 'Filter tabs',
            type: 'categories',
            default: [],
            help: 'Choose which age-band categories appear as filter tabs. Drag to set their order. Leave empty to auto-list your month-range categories.',
          },
          {
            key: 'cardImage',
            label: 'Banner photo',
            type: 'image',
            default: '',
            help: 'Full-width photo above the filter pills. Leave empty to use the default illustration.',
          },
        ],
      },
      {
        id: 'testimonials',
        title: 'Testimonials',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'Words people say about our packages',
          },
          {
            key: 'statsRow',
            label: 'Trust stats (above the testimonials)',
            type: 'repeater',
            default: [
              { value: '100%', label: 'Satisfied customers' },
              { value: '500+', label: 'Families all over Bangladesh trust us' },
              { value: '100+', label: 'Renewed Customers' },
            ],
            help: 'Small stat row shown above the testimonial cards. Leave empty to hide it.',
            item: {
              fields: [
                { key: 'value', label: 'Value', type: 'text' },
                { key: 'label', label: 'Label', type: 'text' },
              ],
            },
          },
          {
            key: 'quotes',
            label: 'Testimonials',
            type: 'repeater',
            default: [],
            help: 'Each testimonial: a heading, the quote, the author + city, a photo (shown in a circle above the card — a square portrait works best), and an accent colour used behind the author’s initials when there is no photo.',
            item: {
              fields: [
                { key: 'title', label: 'Heading', type: 'text' },
                { key: 'body', label: 'Quote', type: 'textarea' },
                { key: 'author', label: 'Author name', type: 'text' },
                { key: 'city', label: 'City', type: 'text' },
                { key: 'image', label: 'Photo', type: 'image' },
                { key: 'color', label: 'Accent colour', type: 'color' },
              ],
            },
          },
        ],
      },
      {
        id: 'stats',
        title: 'Delivered worldwide (image slider)',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'Trusted by Thousands of Families Nationwide',
          },
          {
            key: 'images',
            label: 'Slider images',
            type: 'repeater',
            default: [],
            help: 'Photos that slide across the section. Add as many as you like.',
            item: {
              fields: [{ key: 'image', label: 'Image', type: 'image' }],
            },
          },
        ],
      },
      {
        id: 'faq',
        title: 'FAQ',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'FAQ' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default:
              "We compiled a list of answers to address your most pressing questions regarding our services.",
          },
          {
            key: 'items',
            label: 'FAQ items',
            type: 'repeater',
            default: [],
            item: {
              fields: [
                { key: 'question', label: 'Question', type: 'text' },
                { key: 'answer', label: 'Answer', type: 'textarea' },
              ],
            },
          },
        ],
      },
    ],
  },

  {
    slug: 'about',
    title: 'About Us',
    routePath: '/about',
    category: 'content',
    sections: [
      {
        id: 'hero',
        title: 'Page hero',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'About us' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              'We create thoughtful, fun-filled, eco-friendly, and development-focused toys that inspire curiosity, creativity, and learning for growing minds.',
          },
          { key: 'imageUrl', label: 'Hero image', type: 'image', default: '' },
        ],
      },
      {
        id: 'ourStory',
        title: 'Our Story',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Our Story' },
          {
            key: 'body',
            label: 'Body',
            type: 'richtext',
            default:
              '<p>At BrainyBox we believe that every child deserves the best start in life. As parents ourselves, we understand the challenges of raising kids in a world dominated by screens. We noticed how easily children get drawn to digital devices, often at the cost of their creativity, curiosity, and hands-on learning. That&rsquo;s why we set out on a mission to create something truly special &mdash; a screen-free, eco-friendly, and brain-boosting toy package that grows with your child.</p><p>Our journey started with a simple idea: a toy package that entertains, educates, and nurtures child development. Partnering with experts, we created a unique subscription service that helps kids learn, play, and grow &mdash; screen-free.</p>',
          },
          { key: 'imageUrl', label: 'Image', type: 'image', default: '' },
          {
            key: 'features',
            label: 'Feature cards (below the text)',
            type: 'repeater',
            help: 'The two small icon cards under the story text (e.g. "Safe & Educational Toys"). The icon rotates automatically per card.',
            default: [
              {
                title: 'Safe & Educational Toys',
                body: "High-quality, safe, and educational toys tailored to your child's growth stage.",
              },
              {
                title: 'Convenient Monthly Delivery',
                body: 'Fresh, engaging toys delivered to your doorstep every month.',
              },
            ],
            item: {
              fields: [
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Description', type: 'textarea' },
              ],
            },
          },
        ],
      },
      {
        id: 'whoWeAre',
        title: 'Who We Are',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Who We Are?' },
          {
            key: 'body',
            label: 'Body',
            type: 'richtext',
            default:
              '<p>At BrainyBox, we&rsquo;re on a mission to give babies the smartest, safest, and most engaging start in life. Our eco-friendly, toxin-free subscription boxes are designed by child development experts and handcrafted with love by skilled artisans &mdash; many of them mothers themselves.</p><p>Each box is carefully curated to match your baby&rsquo;s sensory milestones, ensuring they grow, explore, and learn without screen time or toxic materials. Join us in creating a smarter, safer, and more joyful childhood for your little one!</p>',
          },
          { key: 'imageUrl', label: 'Image', type: 'image', default: '' },
        ],
      },
      {
        id: 'howPackagesWork',
        title: 'How Packages Work (3 steps)',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'How Our Packages Work' },
          {
            key: 'steps',
            label: 'Steps',
            type: 'repeater',
            default: [],
            help: 'Tip: use “Copy from Home” to reuse the home page steps.',
            item: {
              fields: [
                { key: 'title', label: 'Step title', type: 'text' },
                { key: 'body', label: 'Step body', type: 'text' },
              ],
            },
          },
        ],
      },
      {
        id: 'stats',
        title: 'Delivered worldwide (image slider)',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'Thousands of packages delivered worldwide!',
          },
          {
            key: 'images',
            label: 'Slider images',
            type: 'repeater',
            default: [],
            help: 'Photos that slide across the section. Tip: use “Copy from Home” to reuse the home slider.',
            item: {
              fields: [{ key: 'image', label: 'Image', type: 'image' }],
            },
          },
        ],
      },
      {
        id: 'newsletter',
        title: 'Newsletter signup',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'OUR NEWSLETTER!' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default:
              'It only takes a second to be the first to find out about our latest news',
          },
          {
            key: 'imageUrl',
            label: 'Background image',
            type: 'image',
            help: 'Optional. Fills the whole newsletter card behind the text (a soft dark overlay keeps the text readable). Leave empty to keep the mint background.',
          },
          {
            key: 'accentLeft',
            label: 'Top-left photo accent',
            type: 'image',
            help: 'Optional small image pinned to the top-left of the card. Leave empty to keep the built-in illustration (only shows when there is no background image).',
          },
          {
            key: 'accentRight',
            label: 'Bottom-right photo accent',
            type: 'image',
            help: 'Optional small image pinned to the bottom-right of the card.',
          },
        ],
      },
    ],
  },

  {
    slug: 'impact',
    title: 'Impact',
    routePath: '/impact',
    category: 'content',
    sections: [
      {
        id: 'hero',
        title: 'Page hero',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'Our Impact to make a positive change',
          },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              'We believe in creating products that make a difference—not just for your family, but for the world',
          },
          { key: 'ctaLabel', label: 'Button label', type: 'text', default: 'Get Started Now' },
          { key: 'ctaHref', label: 'Button link', type: 'url', default: '/shop' },
          { key: 'imageUrl', label: 'Hero image', type: 'image', default: '' },
        ],
      },
      {
        id: 'beyondScreens',
        title: 'Beyond Screens (3 features)',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'Supporting Child Development Beyond Screens',
          },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              "We understand the challenges parents face in today's digital age. That's why we prioritize hands-on, interactive play that promote",
          },
          {
            key: 'features',
            label: 'Features',
            type: 'repeater',
            default: [
              {
                title: 'Cognitive development',
                body: "Cognitive development is the process by which a person's ability to think and reason grows",
              },
              {
                title: 'Schedule Delivery',
                body: "Emotional resilience is the ability to cope with life's difficulties and adapt to stressful situations",
              },
              {
                title: 'Share the Joy',
                body: 'Physical activity can help children develop fundamental movement skills',
              },
            ],
            help: 'Each feature: a circle icon image, a title and a short line.',
            item: {
              fields: [
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Description', type: 'textarea' },
                { key: 'image', label: 'Icon image', type: 'image' },
                { key: 'color', label: 'Icon background colour', type: 'color' },
              ],
            },
          },
        ],
      },
      {
        id: 'handsOnPlay',
        title: 'Hands-On Play (image cards)',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'Encouraging Hands-On, Imaginative Play',
          },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              'Our products are designed to engage children in meaningful, screen-free play that supports their development and strengthens family bonds.',
          },
          {
            key: 'cards',
            label: 'Cards',
            type: 'repeater',
            default: [
              {
                tag: 'Cognitive development',
                title: 'Holistic Growth',
                body: 'We focus on nurturing every aspect of a child’s development—cognitive, emotional, social, and physical—through thoughtfully designed toys and activities that adapt as they grow.',
              },
              {
                tag: 'Sensory play',
                title: 'Curiosity Ignited',
                body: 'From STEM kits to sensory play, our products encourage children to ask questions, explore new concepts, and discover the world around them with wonder and excitement.',
              },
              {
                tag: 'Eco-friendly toys',
                title: 'Diverse Experiences',
                body: 'With a wide range of products—from cultural storybooks to eco-friendly toys—we ensure every child finds something that resonates with their interests, background, and learning style.',
              },
            ],
            help: 'Each card: a photo, a tag pill, a title and a description.',
            item: {
              fields: [
                { key: 'tag', label: 'Tag', type: 'text' },
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Description', type: 'textarea' },
                { key: 'image', label: 'Photo', type: 'image' },
              ],
            },
          },
        ],
      },
      {
        id: 'stageGrowth',
        title: 'Every Stage of Growth (3 pillars)',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'Nurturing Every Stage of Growth',
          },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              'Helping children thrive with play-based learning, sensory exploration, and cognitive development for a bright and curious future.',
          },
          {
            key: 'pillars',
            label: 'Pillars',
            type: 'repeater',
            default: [
              {
                title: 'Encouraging Creativity',
                body: 'Open-ended toys inspire imagination, problem-solving, and independent thinking in young minds.',
              },
              {
                title: 'Cognitive development',
                body: 'Interactive play strengthens memory, focus, and logical reasoning through hands-on experiences.',
              },
              {
                title: 'Building Strong Foundations',
                body: 'Early play enhances motor skills, coordination, and sensory awareness for lifelong learning.',
              },
            ],
            help: 'Each pillar: a circle icon image, a title and a short line.',
            item: {
              fields: [
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Description', type: 'textarea' },
                { key: 'image', label: 'Icon image', type: 'image' },
                { key: 'color', label: 'Icon background colour', type: 'color' },
              ],
            },
          },
        ],
      },
      {
        id: 'lifelongLearning',
        title: 'Lifelong Learning (left card + grid)',
        fields: [
          {
            key: 'cardTitle',
            label: 'Left card title',
            type: 'text',
            default: 'Building a Love for Lifelong Learning',
          },
          {
            key: 'cardBody',
            label: 'Left card text',
            type: 'textarea',
            default:
              'Ready to experience the magic? Learn more about our products and see why parents, caregivers, and educators love us.',
          },
          { key: 'cardImage', label: 'Left card image', type: 'image', default: '' },
          {
            key: 'cards',
            label: 'Cards',
            type: 'repeater',
            default: [
              { title: 'Encouraging Curiosity', body: 'Kids who explore become lifelong learners.' },
              { title: 'Exploration', body: 'Engaged learners absorb more effectively.' },
              { title: 'Self-Directed Learning', body: 'Encourages independence and confidence.' },
              { title: 'Parental Involvement', body: 'Strengthens bonds and shared learning experiences.' },
            ],
            help: 'Each card: a photo, a title and a short line.',
            item: {
              fields: [
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Description', type: 'textarea' },
                { key: 'image', label: 'Photo', type: 'image' },
              ],
            },
          },
        ],
      },
    ],
  },

  {
    slug: 'shop-by-age',
    title: 'Shop by Age',
    routePath: '/shop-by-age',
    category: 'content',
    sections: [
      {
        id: 'intro',
        title: 'Page intro',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Shop by Age' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              'Find the perfect, age-appropriate play kit for every stage of your child’s growth.',
          },
        ],
      },
      {
        id: 'hero',
        title: 'Age banner',
        fields: [
          {
            key: 'banners',
            label: 'Per-age banners',
            type: 'repeater',
            default: [],
            help: 'Add a banner for each age. Pick the age, upload a background image, and optionally override the title/subtitle. Any age you do not list here falls back to its WooCommerce category image + name.',
            item: {
              fields: [
                { key: 'age', label: 'Age page', type: 'agePage' },
                { key: 'image', label: 'Banner image', type: 'image' },
                { key: 'title', label: 'Title (optional)', type: 'text' },
                { key: 'subtitle', label: 'Subtitle (optional)', type: 'textarea' },
              ],
            },
          },
          {
            key: 'fallbackSubtitle',
            label: 'Fallback subtitle',
            type: 'textarea',
            default:
              'Explore adorable toys designed to inspire learning, creativity and joyful play every day.',
            help: 'Shown over the banner when an age has no subtitle above and no description in WooCommerce.',
          },
        ],
      },
      {
        id: 'empty',
        title: 'Empty state',
        fields: [
          {
            key: 'message',
            label: 'No-packages message',
            type: 'textarea',
            default: 'No packages published for this age yet. Check back soon.',
          },
        ],
      },
    ],
  },

  {
    slug: 'contact',
    title: 'Contact Us',
    routePath: '/contact',
    category: 'content',
    sections: [
      {
        id: 'hero',
        title: 'Page hero',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Contact Us' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              "Have questions? We're here to help! Reach out for support, inquiries, or collaborations.",
          },
          { key: 'imageUrl', label: 'Hero image', type: 'image', default: '' },
        ],
      },
      {
        id: 'form',
        title: 'Contact form',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Wanna Say Hi?' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default: "Here's where to find us & when we're around!",
          },
          {
            key: 'submitLabel',
            label: 'Submit button label',
            type: 'text',
            default: 'Send Message',
          },
        ],
      },
      {
        id: 'info',
        title: 'Get in touch panel',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Get in Touch' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default: "We'd Love to Hear From You, Lets Get In Touch!",
          },
          { key: 'hours', label: 'Opening hours', type: 'textarea', default: '' },
        ],
      },
    ],
  },

  {
    slug: 'testimonials',
    title: 'Testimonials',
    routePath: '/testimonials',
    category: 'content',
    sections: [
      {
        id: 'hero',
        title: 'Page hero',
        fields: [
          {
            key: 'title',
            label: 'Title',
            type: 'text',
            default: 'What Parents Say',
          },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'textarea',
            default:
              'Real stories from families who chose screen-free, development-focused play. See how BrainyBox is helping children learn, grow, and thrive.',
          },
          { key: 'imageUrl', label: 'Hero image', type: 'image', default: '' },
        ],
      },
      {
        id: 'testimonials',
        title: 'Testimonials',
        fields: [
          {
            key: 'title',
            label: 'Section title',
            type: 'text',
            default: 'Words people say about our packages',
          },
          {
            key: 'statsRow',
            label: 'Trust stats (above the testimonials)',
            type: 'repeater',
            default: [
              { value: '100%', label: 'Satisfied customers' },
              { value: '500+', label: 'Families all over Bangladesh trust us' },
              { value: '100+', label: 'Renewed Customers' },
            ],
            help: 'Small stat row shown above the testimonial cards.',
            item: {
              fields: [
                { key: 'value', label: 'Value', type: 'text' },
                { key: 'label', label: 'Label', type: 'text' },
              ],
            },
          },
          {
            key: 'quotes',
            label: 'Testimonials',
            type: 'repeater',
            default: [
              {
                title: "The best medium for a child's learning!",
                body: '"My son used to speak very little before, but now he chats with us and plays. BrainyBox has worked wonderfully for him!"',
                author: 'Nusrat Jahan',
                city: 'Dhaka',
                color: '#D69447',
              },
              {
                title: 'Effective for Child Development',
                body: 'After using BrainyBox, a noticeable change has come over my child. They can now recognise colors, shapes, and new words. This is not just a mere toy, but a powerful medium for learning.',
                author: 'Tanveer Ahmed',
                city: 'Dhaka',
                color: '#A8C8B4',
              },
            ],
            help: 'Each testimonial: a heading, the quote, the author + city, a photo (shown in a circle above the card — a square portrait works best), and an accent colour used behind the author’s initials when there is no photo.',
            item: {
              fields: [
                { key: 'title', label: 'Heading', type: 'text' },
                { key: 'body', label: 'Quote', type: 'textarea' },
                { key: 'author', label: 'Author name', type: 'text' },
                { key: 'city', label: 'City', type: 'text' },
                { key: 'image', label: 'Photo', type: 'image' },
                { key: 'color', label: 'Accent colour', type: 'color' },
              ],
            },
          },
        ],
      },
      {
        id: 'newsletter',
        title: 'Newsletter',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'OUR NEWSLETTER!' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default:
              'It only takes a second to be the first to find out about our latest news',
          },
        ],
      },
    ],
  },

  {
    slug: 'gifting',
    title: 'Gifting',
    routePath: '/gifting',
    category: 'content',
    sections: [
      {
        id: 'hero',
        title: 'Hero',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Give the Gift of Creative Learning' },
          { key: 'subtitle', label: 'Subtitle', type: 'textarea', default: '' },
          { key: 'ctaLabel', label: 'CTA label', type: 'text', default: 'Buy Our Packages' },
          { key: 'ctaHref', label: 'CTA link', type: 'url', default: '/shop' },
          { key: 'imageUrl', label: 'Hero image', type: 'image', default: '' },
        ],
      },
      {
        id: 'findGift',
        title: 'How to Find the Perfect Gift',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'How to Find the Perfect Gift' },
          { key: 'subtitle', label: 'Subtitle', type: 'text', default: '' },
          {
            key: 'steps',
            label: 'Steps',
            type: 'repeater',
            default: [],
            help: 'Each step: a title, a short body, and an optional icon image (leave the image empty to keep the built-in icon).',
            item: {
              fields: [
                { key: 'title', label: 'Step title', type: 'text' },
                { key: 'body', label: 'Step body', type: 'text' },
                { key: 'iconUrl', label: 'Step icon (image)', type: 'image' },
              ],
            },
          },
        ],
      },
      {
        id: 'simple',
        title: 'Gifting Made Simple',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Gifting Made Simple' },
          { key: 'subtitle', label: 'Subtitle', type: 'text', default: '' },
          {
            key: 'steps',
            label: 'Steps',
            type: 'repeater',
            default: [],
            help: 'Each step: a title, a short body, and an optional icon image (leave the image empty to keep the built-in icon).',
            item: {
              fields: [
                { key: 'title', label: 'Step title', type: 'text' },
                { key: 'body', label: 'Step body', type: 'text' },
                { key: 'iconUrl', label: 'Step icon (image)', type: 'image' },
              ],
            },
          },
        ],
      },
      {
        id: 'ticker',
        title: 'Benefit strip (scrolling band)',
        fields: [
          { key: 'shopLabel', label: '“Shop” chip label', type: 'text', default: 'Shop' },
          { key: 'shopHref', label: '“Shop” chip link', type: 'url', default: '/shop' },
          {
            key: 'items',
            label: 'Benefit items',
            type: 'repeater',
            default: [],
            help: 'The values shown in the scrolling terracotta strip. Each has a label and an optional icon image (leave empty to keep the built-in icon).',
            item: {
              fields: [
                { key: 'label', label: 'Label', type: 'text' },
                { key: 'iconUrl', label: 'Icon (image)', type: 'image' },
              ],
            },
          },
        ],
      },
      {
        id: 'feelGood',
        title: 'Feel Good & Enjoy Every Day',
        fields: [
          { key: 'title', label: 'Section title', type: 'text', default: 'Feel good & enjoy every day' },
          {
            key: 'cards',
            label: 'Cards',
            type: 'repeater',
            default: [],
            help: 'The photo cards at the bottom. Each has a small chip badge, a title, a body, and an image. The middle card renders larger.',
            item: {
              fields: [
                { key: 'chip', label: 'Chip badge', type: 'text' },
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Body', type: 'textarea' },
                { key: 'image', label: 'Image', type: 'image' },
              ],
            },
          },
        ],
      },
    ],
  },

  {
    slug: 'shop',
    title: 'Shop',
    routePath: '/shop',
    category: 'system',
    sections: [
      {
        id: 'header',
        title: 'Page header',
        fields: [
          { key: 'emptyMessage', label: 'Empty results message', type: 'text', default: 'No products match these filters.' },
        ],
      },
      {
        id: 'banner',
        title: 'Bottom banner',
        fields: [
          { key: 'eyebrow', label: 'Eyebrow', type: 'text', default: 'New in Store' },
          {
            key: 'title',
            label: 'Title',
            type: 'textarea',
            default: 'Explore with Passion,\nGrow with Happiness',
            help: 'Use a line break for two lines.',
          },
          { key: 'image', label: 'Background image', type: 'image', default: '' },
          { key: 'ctaLabel', label: 'Button label', type: 'text', default: 'Shop Now' },
          { key: 'ctaHref', label: 'Button link', type: 'url', default: '/shop' },
        ],
      },
      {
        id: 'whyChoose',
        title: 'Why Choose Us (3 pillars)',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Why Choose BrainyBox?' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default: 'Toys that grow with your child, delivered to your door.',
          },
          {
            key: 'pillars',
            label: 'Pillars',
            type: 'repeater',
            default: [],
            help: 'Each pillar: a circle image, a title, a short line, and a badge colour. Tip: use “Copy from Home” to reuse the home page pillars.',
            item: {
              fields: [
                { key: 'title', label: 'Title', type: 'text' },
                { key: 'body', label: 'Description', type: 'text' },
                { key: 'image', label: 'Circle image', type: 'image' },
                { key: 'badgeColor', label: 'Badge colour', type: 'color' },
              ],
            },
          },
          { key: 'ctaLabel', label: 'Button label', type: 'text', default: 'Learn More About Us' },
          { key: 'ctaHref', label: 'Button link', type: 'url', default: '/about' },
        ],
      },
      {
        id: 'faq',
        title: 'FAQ',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'How Our Packages Work' },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default:
              'We compiled a list of answers to address your most pressing questions regarding our services.',
          },
          {
            key: 'items',
            label: 'FAQ items',
            type: 'repeater',
            default: [],
            help: 'Tip: use “Copy from Home” to reuse the home page FAQ.',
            item: {
              fields: [
                { key: 'question', label: 'Question', type: 'text' },
                { key: 'answer', label: 'Answer', type: 'textarea' },
              ],
            },
          },
        ],
      },
    ],
  },

  {
    slug: 'blog',
    title: 'Blog index',
    routePath: '/blog',
    category: 'system',
    sections: [
      {
        id: 'hero',
        title: 'Page hero',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Insights for Smarter, Happier Childhoods' },
          { key: 'subtitle', label: 'Subtitle', type: 'textarea', default: '' },
          { key: 'imageUrl', label: 'Hero image', type: 'image', default: '' },
        ],
      },
      {
        id: 'list',
        title: 'Article list',
        fields: [
          { key: 'sectionTitle', label: 'Section title', type: 'text', default: 'Latest Articles' },
        ],
      },
    ],
  },

  {
    slug: 'not-found',
    title: '404 / Not Found',
    routePath: '/404',
    category: 'system',
    sections: [
      {
        id: 'main',
        title: 'Body',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: "This page doesn't seem to exist." },
          {
            key: 'subtitle',
            label: 'Subtitle',
            type: 'text',
            default:
              'It looks like the link pointing here was faulty. Maybe try searching?',
          },
          { key: 'searchPlaceholder', label: 'Search placeholder', type: 'text', default: 'Search' },
        ],
      },
    ],
  },

  {
    slug: 'header',
    title: 'Site header',
    routePath: '__chrome__',
    category: 'chrome',
    description:
      "Edit the announcement bar copy and the search box placeholder.",
    sections: [
      {
        id: 'announcement',
        title: 'Announcement bar (scrolling ticker)',
        fields: [
          {
            key: 'items',
            label: 'Ticker messages',
            type: 'repeater',
            // English defaults (the base language). The বাংলা variant of each
            // is seeded below in DEFAULT_TICKER_BN and shown on the Bangla
            // store; merchants can edit either from the portal EN / বাংলা tabs.
            default: [
              { text: '🌿 100% natural wooden toys — safe for your child' },
              { text: '🇧🇩 Made with love in Bangladesh' },
              { text: '🧠 Every toy supports your child’s mental development' },
              { text: '🧬 Toxin-free · BPA-free · Child-safe certified' },
              { text: '🌍 Made with eco-friendly materials — for a better planet' },
              { text: '🪵 Handcrafted wood — durable and long-lasting' },
              { text: '👩‍⚕️ Recommended by child development experts' },
            ],
            help: 'Each message scrolls across the top bar in an infinite loop (separated by a dot, pauses when hovered). Add as many as you like. Emojis are supported. If empty, the single fallback text below is used.',
            item: {
              fields: [
                { key: 'text', label: 'Message', type: 'text' },
              ],
            },
          },
          {
            key: 'text',
            label: 'Fallback text (used only if no ticker messages above)',
            type: 'text',
            default:
              "40% off your first box - automatically applied at checkout! Limited time, don't miss it",
          },
        ],
      },
      {
        id: 'nav',
        title: 'Navigation copy',
        fields: [
          { key: 'searchPlaceholder', label: 'Search placeholder', type: 'text', default: 'What are you looking for?' },
        ],
      },
    ],
  },

  {
    slug: 'footer',
    title: 'Site footer',
    routePath: '__chrome__',
    category: 'chrome',
    sections: [
      {
        id: 'seoText',
        title: 'SEO text block (above footer, every page)',
        fields: [
          {
            key: 'body',
            label: 'Content',
            type: 'richtext',
            default: '',
            help: 'A rich-text block shown on EVERY page just above the footer — great for an SEO paragraph about your brand, keywords, and internal links. Leave empty to hide it.',
          },
        ],
      },
      {
        id: 'brand',
        title: 'Brand block',
        fields: [
          {
            key: 'description',
            label: 'Brand description',
            type: 'textarea',
            default:
              'Discover eco-friendly, sensory rich, and culturally inclusive toys and books designed to spark curiosity, creativity, and growth.',
          },
        ],
      },
      {
        id: 'aiThinks',
        title: 'What AI thinks (badges)',
        fields: [
          {
            key: 'title',
            label: 'Heading',
            type: 'text',
            default: 'What AI really thinks about us',
          },
          {
            key: 'items',
            label: 'Badges',
            type: 'repeater',
            default: [],
            help: 'Add AI-platform logos (ChatGPT, Gemini, Perplexity, Google AI…) as small icons. Each can link out. Leave empty to hide the section.',
            item: {
              fields: [
                { key: 'image', label: 'Icon image', type: 'image' },
                { key: 'href', label: 'Link (optional)', type: 'url' },
                { key: 'label', label: 'Name (alt / tooltip)', type: 'text' },
              ],
            },
          },
        ],
      },
      {
        id: 'companyInfo',
        title: 'Company Info column',
        fields: [
          { key: 'title', label: 'Column title', type: 'text', default: 'Company Info' },
          {
            key: 'links',
            label: 'Links',
            type: 'repeater',
            default: [
              { label: 'About us', href: '/about' },
              { label: 'Impact', href: '/impact' },
              { label: 'Blog', href: '/blog' },
            ],
            item: {
              fields: [
                { key: 'label', label: 'Label', type: 'text' },
                { key: 'href', label: 'Link', type: 'url' },
              ],
            },
          },
        ],
      },
      {
        id: 'quickLinks',
        title: 'Quick Links column',
        fields: [
          { key: 'title', label: 'Column title', type: 'text', default: 'Quick Links' },
          {
            key: 'links',
            label: 'Links',
            type: 'repeater',
            default: [],
            item: {
              fields: [
                { key: 'label', label: 'Label', type: 'text' },
                { key: 'href', label: 'Link', type: 'url' },
              ],
            },
          },
        ],
      },
      {
        id: 'customerCare',
        title: 'Customer Care column',
        fields: [
          { key: 'title', label: 'Column title', type: 'text', default: 'Customer Care' },
          { key: 'phone', label: 'Phone', type: 'text', default: '' },
          { key: 'hotline', label: 'Hotline', type: 'text', default: '' },
          { key: 'address', label: 'Address', type: 'textarea', default: '' },
        ],
      },
      {
        id: 'payment',
        title: 'Payment methods (footer bottom)',
        fields: [
          {
            key: 'items',
            label: 'Payment method logos',
            type: 'repeater',
            default: [],
            help: 'Upload the payment-method logos you accept (Visa, Mastercard, bKash, Nagad, Rocket…). They show in the footer’s bottom row. Leave empty to hide.',
            item: {
              fields: [
                { key: 'image', label: 'Logo image', type: 'image' },
                { key: 'label', label: 'Name (alt text)', type: 'text' },
              ],
            },
          },
        ],
      },
      {
        id: 'legal',
        title: 'Legal line',
        fields: [
          { key: 'copyright', label: 'Copyright text', type: 'text', default: '©2024-2025 All Rights Reserved' },
          { key: 'poweredByPrefix', label: 'Powered-by prefix', type: 'text', default: 'Powered by' },
          { key: 'poweredByText', label: 'Powered-by name', type: 'text', default: 'shurjoPay' },
          {
            key: 'poweredByHref',
            label: 'Powered-by link',
            type: 'url',
            default: 'https://shurjopay.com.bd',
            help: 'Leave the name blank to hide the “Powered by” line entirely.',
          },
        ],
      },
    ],
  },

  {
    slug: 'checkout',
    title: 'Checkout page',
    routePath: '/checkout',
    category: 'system',
    sections: [
      {
        id: 'heading',
        title: 'Headings',
        fields: [
          { key: 'pageTitle', label: 'Page title', type: 'text', default: 'Checkout' },
          {
            key: 'shippingTitle',
            label: 'Shipping-details heading',
            type: 'text',
            default: 'Shipping Details',
          },
          { key: 'summaryTitle', label: 'Order-summary heading', type: 'text', default: 'Your Order' },
        ],
      },
      {
        id: 'payment',
        title: 'Payment methods',
        fields: [
          { key: 'title', label: 'Section heading', type: 'text', default: 'Payment Methods' },
          {
            key: 'codEnabled',
            label: 'Show “Cash on Delivery”',
            type: 'toggle',
            default: true,
            help: 'Turn off to hide the Cash-on-Delivery option at checkout.',
          },
          { key: 'codLabel', label: 'Cash-on-delivery label', type: 'text', default: 'Cash on Delivery' },
          {
            key: 'codSub',
            label: 'Cash-on-delivery subtitle',
            type: 'text',
            default: 'Pay with cash on delivery',
          },
          {
            key: 'otherEnabled',
            label: 'Show “Other Payment Methods”',
            type: 'toggle',
            default: true,
            help: 'Turn off to hide online / other payment methods at checkout.',
          },
          { key: 'otherLabel', label: 'Other-payment label', type: 'text', default: 'Other Payment Methods' },
          {
            key: 'otherSub',
            label: 'Other-payment subtitle',
            type: 'text',
            default: 'Make payment through bKash, Nagad, Rocket',
          },
          {
            key: 'logos',
            label: 'Payment method logos',
            type: 'repeater',
            default: [],
            help: 'Upload the payment-method logos you accept (bKash, Nagad, Rocket, Visa, Mastercard…). They show next to the “Other Payment Methods” option. Leave empty to hide.',
            item: {
              fields: [
                { key: 'image', label: 'Logo image', type: 'image' },
                { key: 'label', label: 'Name (alt text)', type: 'text' },
              ],
            },
          },
        ],
      },
      {
        id: 'baby',
        title: 'Baby-info card',
        fields: [
          { key: 'title', label: 'Card heading', type: 'text', default: 'Tell us about your little one 🎁' },
          {
            key: 'hint',
            label: 'Card subtitle',
            type: 'text',
            default:
              'We’ll pick perfectly age-matched toys — and send a sweet birthday surprise!',
          },
        ],
      },
    ],
  },

  // ─── Policies — slug-based so they all use the same set of fields
  {
    slug: 'refund-return',
    title: 'Refund & Return Policy',
    routePath: '/policies/refund-return',
    category: 'policy',
    sections: [
      {
        id: 'page',
        title: 'Page content',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Refund & Return Policy' },
          { key: 'intro', label: 'Intro paragraph', type: 'textarea', default: '' },
          { key: 'body', label: 'Body', type: 'richtext', default: '' },
        ],
      },
    ],
  },
  {
    slug: 'terms-conditions',
    title: 'Terms & Conditions',
    routePath: '/policies/terms-conditions',
    category: 'policy',
    sections: [
      {
        id: 'page',
        title: 'Page content',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Terms & Conditions' },
          { key: 'intro', label: 'Intro paragraph', type: 'textarea', default: '' },
          { key: 'body', label: 'Body', type: 'richtext', default: '' },
        ],
      },
    ],
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    routePath: '/policies/privacy',
    category: 'policy',
    sections: [
      {
        id: 'page',
        title: 'Page content',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Privacy Policy' },
          { key: 'intro', label: 'Intro paragraph', type: 'textarea', default: '' },
          { key: 'body', label: 'Body', type: 'richtext', default: '' },
        ],
      },
    ],
  },
  {
    slug: 'disclaimer',
    title: 'Disclaimer',
    routePath: '/policies/disclaimer',
    category: 'policy',
    sections: [
      {
        id: 'page',
        title: 'Page content',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Disclaimer' },
          { key: 'intro', label: 'Intro paragraph', type: 'textarea', default: '' },
          { key: 'body', label: 'Body', type: 'richtext', default: '' },
        ],
      },
    ],
  },
  {
    slug: 'benefits',
    title: 'Benefits',
    routePath: '/policies/benefits',
    category: 'policy',
    sections: [
      {
        id: 'page',
        title: 'Page content',
        fields: [
          { key: 'title', label: 'Title', type: 'text', default: 'Benefits' },
          { key: 'intro', label: 'Intro paragraph', type: 'textarea', default: '' },
          { key: 'body', label: 'Body', type: 'richtext', default: '' },
        ],
      },
    ],
  },
];

// Quick lookup by slug.
const SCHEMA_BY_SLUG = new Map(PAGE_SCHEMAS.map((s) => [s.slug, s]));

export function getPageSchema(slug) {
  return SCHEMA_BY_SLUG.get(String(slug || '').toLowerCase()) || null;
}

// Returns the default `sections` object for a known page —
// every section + field populated with its schema default.
// Used to seed new docs and to merge over the merchant's saved
// sections so newly added fields stay usable.
export function buildDefaultSections(slug) {
  const schema = getPageSchema(slug);
  if (!schema) return {};
  const out = {};
  for (const section of schema.sections) {
    out[section.id] = {};
    for (const field of section.fields) {
      // Repeaters default to [] (or schema default if explicitly set).
      // Other field types default to the schema's default value.
      out[section.id][field.key] =
        field.default !== undefined ? field.default : '';
    }
  }
  return out;
}

// Merge merchant overrides over the schema defaults. Returns a
// fully-populated sections object. Removes keys that aren't in the
// current schema (so renamed / removed fields don't ship to
// public).
export function mergeSectionsWithSchema(slug, savedSections) {
  const schema = getPageSchema(slug);
  if (!schema) return savedSections || {};
  const merged = {};
  for (const section of schema.sections) {
    merged[section.id] = {};
    const saved = (savedSections && savedSections[section.id]) || {};
    for (const field of section.fields) {
      const v = saved[field.key];
      // "Has a value" = not null, not empty string, and (for repeaters) not an
      // empty array — so a saved empty repeater doesn't shadow the schema's
      // default items in the editor.
      const hasValue =
        v != null && v !== '' && !(Array.isArray(v) && v.length === 0);
      merged[section.id][field.key] = hasValue
        ? v
        : field.default !== undefined
          ? field.default
          : '';
    }
  }
  return merged;
}
