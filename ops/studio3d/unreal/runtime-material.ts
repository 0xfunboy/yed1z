// Generated into the editor plugin only. Package registration and saving belong to the commandlet.
export const materialSource=String.raw`
#include "MaterialEditingLibrary.h"
#include "Materials/Material.h"
#include "Materials/MaterialExpressionVertexColor.h"
#include "UObject/Package.h"

static UMaterial* BuildHarborMaterial()
{
    UPackage* OuterPackage = CreatePackage(TEXT("/Game/Yed1z/Generated/M_Harbor"));
    if (!OuterPackage) return nullptr;
    UMaterial* Surface = NewObject<UMaterial>(OuterPackage, TEXT("M_Harbor"), RF_Public | RF_Standalone);
    if (!Surface) return nullptr;
    Surface->TwoSided = true;
    UMaterialExpression* Paint = UMaterialEditingLibrary::CreateMaterialExpression(
        Surface, UMaterialExpressionVertexColor::StaticClass(), -310, 0);
    if (!Paint || !UMaterialEditingLibrary::ConnectMaterialProperty(Paint, FString(), MP_BaseColor)) return nullptr;
    Surface->PostEditChange();
    Surface->MarkPackageDirty();
    return Surface;
}
`;
