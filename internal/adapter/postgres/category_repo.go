package postgres

import (
	"context"

	"github.com/positron48/budget/internal/domain"
)

type CategoryRepo struct{ pool *Pool }

func NewCategoryRepo(pool *Pool) *CategoryRepo { return &CategoryRepo{pool: pool} }

func (r *CategoryRepo) Create(ctx context.Context, tenantID string, kind domain.CategoryKind, code string, parentID *string, isActive bool, translations []domain.CategoryTranslation) (domain.Category, error) {
	var c domain.Category
	err := r.pool.DB.QueryRow(ctx,
		`INSERT INTO categories (tenant_id, kind, code, parent_id, is_active) VALUES ($1,$2,$3,$4,$5)
         RETURNING id, tenant_id, kind, code, parent_id, is_active, created_at`,
		tenantID, string(kind), code, parentID, isActive,
	).Scan(&c.ID, &c.TenantID, &c.Kind, &c.Code, &c.ParentID, &c.IsActive, &c.CreatedAt)
	if err != nil {
		return domain.Category{}, err
	}
	// translations
	for _, tr := range translations {
		if _, err := r.pool.DB.Exec(ctx,
			`INSERT INTO category_i18n (category_id, locale, name, description) VALUES ($1,$2,$3,$4)
             ON CONFLICT (category_id, locale) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description`,
			c.ID, tr.Locale, tr.Name, tr.Description,
		); err != nil {
			return domain.Category{}, err
		}
	}
	c.Translations = translations
	return c, nil
}

func (r *CategoryRepo) Update(ctx context.Context, id string, code string, parentID *string, isActive bool, translations []domain.CategoryTranslation) (domain.Category, error) {
	_, err := r.pool.DB.Exec(ctx,
		`UPDATE categories SET code=$2, parent_id=$3, is_active=$4 WHERE id=$1`, id, code, parentID, isActive,
	)
	if err != nil {
		return domain.Category{}, err
	}
	for _, tr := range translations {
		if _, err := r.pool.DB.Exec(ctx,
			`INSERT INTO category_i18n (category_id, locale, name, description) VALUES ($1,$2,$3,$4)
             ON CONFLICT (category_id, locale) DO UPDATE SET name=EXCLUDED.name, description=EXCLUDED.description`,
			id, tr.Locale, tr.Name, tr.Description,
		); err != nil {
			return domain.Category{}, err
		}
	}
	return r.Get(ctx, id)
}

func (r *CategoryRepo) Delete(ctx context.Context, id string) error {
	_, err := r.pool.DB.Exec(ctx, `DELETE FROM categories WHERE id=$1`, id)
	return err
}

func (r *CategoryRepo) Get(ctx context.Context, id string) (domain.Category, error) {
	var c domain.Category
	err := r.pool.query(ctx).QueryRow(ctx,
		`SELECT id, tenant_id, kind, code, parent_id, is_active, created_at FROM categories WHERE id=$1`, id,
	).Scan(&c.ID, &c.TenantID, &c.Kind, &c.Code, &c.ParentID, &c.IsActive, &c.CreatedAt)
	if err != nil {
		return domain.Category{}, err
	}
	rows, err := r.pool.query(ctx).Query(ctx, `SELECT locale, name, description FROM category_i18n WHERE category_id=$1`, id)
	if err != nil {
		return domain.Category{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var tr domain.CategoryTranslation
		if err := rows.Scan(&tr.Locale, &tr.Name, &tr.Description); err != nil {
			return domain.Category{}, err
		}
		c.Translations = append(c.Translations, tr)
	}
	return c, rows.Err()
}

func (r *CategoryRepo) List(ctx context.Context, tenantID string, kind domain.CategoryKind, includeInactive bool) ([]domain.Category, error) {
	// Keep categories without translations and load all names in one query.
	rows, err := r.pool.query(ctx).Query(ctx, `
		SELECT c.id, c.tenant_id, c.kind, c.code, c.parent_id, c.is_active, c.created_at,
		       COALESCE(i.locale, ''), COALESCE(i.name, ''), COALESCE(i.description, '')
		FROM categories c LEFT JOIN category_i18n i ON i.category_id=c.id
		WHERE c.tenant_id=$1 AND c.kind=$2 AND ($3 OR c.is_active)
		ORDER BY c.code, i.locale`, tenantID, string(kind), includeInactive)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []domain.Category
	for rows.Next() {
		var c domain.Category
		var tr domain.CategoryTranslation
		if err := rows.Scan(&c.ID, &c.TenantID, &c.Kind, &c.Code, &c.ParentID, &c.IsActive, &c.CreatedAt, &tr.Locale, &tr.Name, &tr.Description); err != nil {
			return nil, err
		}
		if len(out) == 0 || out[len(out)-1].ID != c.ID {
			out = append(out, c)
		}
		if tr.Locale != "" {
			last := &out[len(out)-1]
			last.Translations = append(last.Translations, tr)
		}
	}
	return out, rows.Err()
}

// GetMany returns categories with translations for the provided ids
func (r *CategoryRepo) GetMany(ctx context.Context, ids []string) (map[string]domain.Category, error) {
	if len(ids) == 0 {
		return map[string]domain.Category{}, nil
	}
	rows, err := r.pool.DB.Query(ctx,
		`SELECT id, tenant_id, kind, code, parent_id, is_active, created_at FROM categories WHERE id = ANY($1)`, ids,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	res := make(map[string]domain.Category, len(ids))
	for rows.Next() {
		var c domain.Category
		if err := rows.Scan(&c.ID, &c.TenantID, &c.Kind, &c.Code, &c.ParentID, &c.IsActive, &c.CreatedAt); err != nil {
			return nil, err
		}
		res[c.ID] = c
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// translations for all
	trRows, err := r.pool.DB.Query(ctx,
		`SELECT category_id, locale, name, description FROM category_i18n WHERE category_id = ANY($1)`, ids,
	)
	if err != nil {
		return nil, err
	}
	defer trRows.Close()
	for trRows.Next() {
		var cid string
		var tr domain.CategoryTranslation
		if err := trRows.Scan(&cid, &tr.Locale, &tr.Name, &tr.Description); err != nil {
			return nil, err
		}
		c := res[cid]
		c.Translations = append(c.Translations, tr)
		res[cid] = c
	}
	return res, trRows.Err()
}

// GetWithLocale returns a category with best-effort localized translation name/description
func (r *CategoryRepo) GetWithLocale(ctx context.Context, id, locale string) (domain.Category, error) {
	c, err := r.Get(ctx, id)
	if err != nil {
		return domain.Category{}, err
	}
	if locale == "" {
		return c, nil
	}
	// Reorder translations to put preferred locale first (best-effort)
	for i := range c.Translations {
		if c.Translations[i].Locale == locale {
			if i != 0 {
				c.Translations[0], c.Translations[i] = c.Translations[i], c.Translations[0]
			}
			break
		}
	}
	return c, nil
}
