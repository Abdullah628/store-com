import { Router } from 'express';
import {
  listBlogPosts,
  getBlogPost,
  createBlogPost,
  updateBlogPost,
  deleteBlogPost,
  listBlogCategories,
  listBlogComments,
  moderateBlogComment,
  deleteBlogComment,
  getBlogFake,
  setBlogFake,
  generateBlogPost,
} from '../controllers/blogPosts.controller.js';

// Portal-side blog post routes. Mounted under /api/blog-posts/* in
// routes/index.js BEHIND requireAuth — only authenticated portal
// users can manage posts. The public read endpoints live in
// publicStorefront.routes for unauthenticated visitors.

const router = Router();

// Literal segments first so they aren't captured by /:id.
router.get('/categories', listBlogCategories);
router.get('/comments', listBlogComments);
router.put('/comments/:id', moderateBlogComment);
router.delete('/comments/:id', deleteBlogComment);
router.post('/generate', generateBlogPost);

router.get('/', listBlogPosts);
router.post('/', createBlogPost);
router.get('/:id', getBlogPost);
router.put('/:id', updateBlogPost);
router.delete('/:id', deleteBlogPost);
router.get('/:id/fake', getBlogFake);
router.put('/:id/fake', setBlogFake);

export default router;
