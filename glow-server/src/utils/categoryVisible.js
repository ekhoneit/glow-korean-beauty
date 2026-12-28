// A product with no subcategory is shown in the shop (All Products, New Arrivals...).
// A product in a subcategory is shown only while its subcategory, category and main category are active.
// Use it inside AND, so it never clashes with a search OR on the same query.
const categoryVisible = () => ({
    OR: [
        { subCategoryId: null },
        { subCategory: { status: true, category: { status: true, mainCategory: { status: true } } } },
    ],
});

module.exports = { categoryVisible };
