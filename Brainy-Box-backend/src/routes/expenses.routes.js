import { Router } from 'express';
import {
  listExpenses,
  getSummary,
  createExpense,
  updateExpense,
  deleteExpense,
  getCategories,
  seedHistorical,
  previewSeedHistorical,
} from '../controllers/expenses.controller.js';

const router = Router();

router.get('/categories', getCategories);
router.get('/summary', getSummary);
router.get('/', listExpenses);
router.post('/', createExpense);
router.post('/seed-historical', seedHistorical);
router.post('/seed-historical/preview', previewSeedHistorical);
router.put('/:id', updateExpense);
router.delete('/:id', deleteExpense);

export default router;
